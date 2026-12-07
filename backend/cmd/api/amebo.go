package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"os"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type ameboPack struct {
	Tokens int
	Price  int64
}

var ameboPacks = map[string]ameboPack{"PACK_23": {23, 4200}, "PACK_50": {50, 6700}, "PACK_75": {75, 8000}, "PACK_100": {100, 10200}}

const ameboVoiceMaxBytes int64 = 5 * 1024 * 1024

var errAmeboInsufficientTokens = errors.New("insufficient amebo tokens")

type ameboTokenReservation struct {
	FreeUsed           int
	PurchasedUsed      int
	FreeRemaining      int
	PurchasedRemaining int
	FreeExpiresAt      time.Time
}

var ameboAudioFiles = map[string]string{
	"audio/webm":  "voice.webm",
	"audio/ogg":   "voice.ogg",
	"audio/wav":   "voice.wav",
	"audio/mpeg":  "voice.mp3",
	"audio/mp4":   "voice.mp4",
	"audio/m4a":   "voice.m4a",
	"audio/x-m4a": "voice.m4a",
}

func registerAmeboRoutes(secure fiber.Router, db *pgxpool.Pool) {
	secure.Post("/amebo/tokens/buy", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		var in struct {
			PackID        string `json:"pack_id"`
			PaymentMethod string `json:"payment_method"`
		}
		if c.BodyParser(&in) != nil {
			return c.Status(400).JSON(errJSON("ERR_INVALID_REQUEST"))
		}
		in.PackID = strings.ToUpper(strings.TrimSpace(in.PackID))
		in.PaymentMethod = strings.ToUpper(strings.TrimSpace(in.PaymentMethod))
		p, ok := ameboPacks[in.PackID]
		if in.PaymentMethod == "" {
			in.PaymentMethod = "WALLET"
		}
		if !ok || (in.PaymentMethod != "WALLET" && in.PaymentMethod != "PAYSTACK") {
			return c.Status(422).JSON(errJSON("ERR_AMEBO_PACK_INVALID"))
		}
		key := strings.TrimSpace(c.Get("Idempotency-Key"))
		if len(key) < 12 || len(key) > 120 {
			return c.Status(400).JSON(errJSON("ERR_IDEMPOTENCY_KEY_REQUIRED"))
		}
		if in.PaymentMethod == "PAYSTACK" {
			if os.Getenv("PAYSTACK_SECRET_KEY") == "" || !receiptSigningConfigured() {
				return c.Status(503).JSON(errJSON("ERR_PAYMENT_SERVICE_NOT_CONFIGURED"))
			}
			var email string
			if err := db.QueryRow(c.UserContext(), `SELECT email FROM users WHERE id=$1 AND email_verified=true`, me.UserID).Scan(&email); err != nil {
				return c.Status(403).JSON(errJSON("ERR_EMAIL_VERIFICATION_REQUIRED"))
			}
			id, reference, authURL, accessCode, err := createPurposePaystackIntent(c.UserContext(), db, me.UserID, email, "AMEBO_TOKENS", key, p.Price*100, map[string]any{"pack_id": in.PackID})
			if err != nil {
				return c.Status(409).JSON(errJSON("ERR_PAYSTACK_INITIALIZE_FAILED"))
			}
			return c.Status(201).JSON(fiber.Map{"payment_intent_id": id, "reference": reference, "authorization_url": authURL, "access_code": accessCode, "status": "PENDING", "pack_id": in.PackID, "tokens": p.Tokens, "price_ngn": p.Price})
		}
		tx, err := db.Begin(c.UserContext())
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		defer tx.Rollback(c.UserContext())
		var existing int
		err = tx.QueryRow(c.UserContext(), `SELECT purchased_tokens FROM amebo_wallets WHERE user_id=$1 FOR UPDATE`, me.UserID).Scan(&existing)
		if err != nil && err != pgx.ErrNoRows {
			return c.Status(503).JSON(errJSON("ERR_AMEBO_WALLET_UNAVAILABLE"))
		}
		if err == pgx.ErrNoRows {
			grant := ameboDailyGrant(c.UserContext(), db, me.UserID)
			_, err = tx.Exec(c.UserContext(), `INSERT INTO amebo_wallets(user_id,free_tokens,free_expires_at,purchased_tokens) VALUES($1,$2,(date_trunc('day',now() AT TIME ZONE 'Africa/Lagos')+interval '1 day') AT TIME ZONE 'Africa/Lagos',0)`, me.UserID, grant)
			if err != nil {
				return c.Status(503).JSON(errJSON("ERR_AMEBO_WALLET_UNAVAILABLE"))
			}
		}
		var prior int
		err = tx.QueryRow(c.UserContext(), `SELECT count(*) FROM ledger_entries WHERE user_id=$1 AND idempotency_key=$2`, me.UserID, "amebo-pack:"+key).Scan(&prior)
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_LEDGER_LOOKUP_FAILED"))
		}
		if prior > 0 {
			_ = tx.Commit(c.UserContext())
			return c.JSON(fiber.Map{"status": "SUCCEEDED", "pack_id": in.PackID, "tokens": p.Tokens, "price_ngn": p.Price})
		}
		var balance int64
		if err = tx.QueryRow(c.UserContext(), `SELECT balance_ngn FROM wallet_accounts WHERE user_id=$1 FOR UPDATE`, me.UserID).Scan(&balance); err != nil {
			return c.Status(404).JSON(errJSON("ERR_WALLET_NOT_FOUND"))
		}
		if balance < p.Price {
			return c.Status(402).JSON(fiber.Map{"error": "ERR_WALLET_BALANCE_INSUFFICIENT", "required_ngn": p.Price, "balance_ngn": balance})
		}
		if _, err = tx.Exec(c.UserContext(), `UPDATE wallet_accounts SET balance_ngn=balance_ngn-$1 WHERE user_id=$2`, p.Price, me.UserID); err != nil {
			return c.Status(500).JSON(errJSON("ERR_WALLET_DEBIT_FAILED"))
		}
		if _, err = tx.Exec(c.UserContext(), `UPDATE amebo_wallets SET purchased_tokens=purchased_tokens+$1 WHERE user_id=$2`, p.Tokens, me.UserID); err != nil {
			return c.Status(500).JSON(errJSON("ERR_AMEBO_TOKEN_CREDIT_FAILED"))
		}
		ledgerID, ledgerErr := insertLedger(c.UserContext(), tx, me.UserID, "amebo-pack:"+key, -p.Price, "AMEBO_TOKENS")
		if ledgerErr != nil {
			return c.Status(409).JSON(errJSON("ERR_LEDGER_WRITE_FAILED"))
		}
		if err = storeSignedReceipt(c.UserContext(), tx, me.UserID, "AMEBO_TOKENS", ledgerID, map[string]any{"pack_id": in.PackID, "tokens": p.Tokens, "amount_ngn": p.Price, "type": "AMEBO_TOKENS", "issued_at": time.Now().UTC().Format(time.RFC3339)}); err != nil {
			return c.Status(503).JSON(errJSON("ERR_RECEIPT_SIGNING_UNAVAILABLE"))
		}
		if err = tx.Commit(c.UserContext()); err != nil {
			return c.Status(500).JSON(errJSON("ERR_AMEBO_PURCHASE_FAILED"))
		}
		return c.Status(201).JSON(fiber.Map{"status": "SUCCEEDED", "pack_id": in.PackID, "tokens": p.Tokens, "price_ngn": p.Price})
	})
	secure.Post("/amebo/chat", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		var in struct {
			Message  string `json:"message"`
			Mode     string `json:"mode"`
			Language string `json:"language"`
		}
		if c.BodyParser(&in) != nil {
			return c.Status(400).JSON(errJSON("ERR_INVALID_REQUEST"))
		}
		in.Message = strings.TrimSpace(in.Message)
		in.Mode = strings.ToUpper(strings.TrimSpace(in.Mode))
		in.Language = strings.ToUpper(strings.TrimSpace(in.Language))
		if in.Mode == "" {
			in.Mode = "TEXT"
		}
		if in.Language == "" {
			in.Language = "PCM"
		}
		if in.Message == "" || len(in.Message) > 4000 || in.Mode != "TEXT" || !map[string]bool{"EN": true, "YO": true, "HA": true, "IG": true, "PCM": true}[in.Language] {
			return c.Status(422).JSON(errJSON("ERR_AMEBO_REQUEST_INVALID"))
		}
		ctx := c.UserContext()
		tx, err := db.Begin(ctx)
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		defer tx.Rollback(ctx)
		grant := ameboDailyGrant(ctx, db, me.UserID)
		_, err = tx.Exec(ctx, `INSERT INTO amebo_wallets(user_id,free_tokens,free_expires_at,purchased_tokens) VALUES($1,$2,(date_trunc('day',now() AT TIME ZONE 'Africa/Lagos')+interval '1 day') AT TIME ZONE 'Africa/Lagos',0) ON CONFLICT(user_id) DO NOTHING`, me.UserID, grant)
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_AMEBO_WALLET_UNAVAILABLE"))
		}
		var free, purchased int
		var expires time.Time
		if err = tx.QueryRow(ctx, `SELECT free_tokens,purchased_tokens,free_expires_at FROM amebo_wallets WHERE user_id=$1 FOR UPDATE`, me.UserID).Scan(&free, &purchased, &expires); err != nil {
			return c.Status(503).JSON(errJSON("ERR_AMEBO_WALLET_UNAVAILABLE"))
		}
		if !expires.After(time.Now()) {
			free = grant
			expires = time.Now().Add(24 * time.Hour)
			if _, err = tx.Exec(ctx, `UPDATE amebo_wallets SET free_tokens=$2,free_expires_at=(date_trunc('day',now() AT TIME ZONE 'Africa/Lagos')+interval '1 day') AT TIME ZONE 'Africa/Lagos' WHERE user_id=$1`, me.UserID, grant); err != nil {
				return c.Status(503).JSON(errJSON("ERR_AMEBO_WALLET_UNAVAILABLE"))
			}
		}
		if free <= 0 && purchased <= 0 {
			return c.Status(402).JSON(errJSON("ERR_AMEBO_INSUFFICIENT_TOKENS"))
		}
		if free > 0 {
			_, err = tx.Exec(ctx, `UPDATE amebo_wallets SET free_tokens=free_tokens-1 WHERE user_id=$1`, me.UserID)
		} else {
			_, err = tx.Exec(ctx, `UPDATE amebo_wallets SET purchased_tokens=purchased_tokens-1 WHERE user_id=$1`, me.UserID)
		}
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_AMEBO_TOKEN_DEBIT_FAILED"))
		}
		if err = tx.Commit(ctx); err != nil {
			return c.Status(503).JSON(errJSON("ERR_AMEBO_TOKEN_DEBIT_FAILED"))
		}
		restoreAndRespond := func(status int, code string) error {
			if restoreErr := restoreAmeboToken(db, me.UserID, free > 0); restoreErr != nil {
				log.Printf("amebo token restoration failed: %v", restoreErr)
				return c.Status(503).JSON(errJSON("ERR_AMEBO_TOKEN_RESTORE_FAILED"))
			}
			return c.Status(status).JSON(errJSON(code))
		}
		persona := map[string]string{"PASSENGER": "passenger", "DRIVER": "driver", "BIKER": "biker", "DISPATCH_RIDER": "dispatch_rider", "PARK_OPERATOR": "operator", "DISPATCHER": "operator"}[me.Role]
		if persona == "" {
			persona = "passenger"
		}
		base := ameboServiceBaseURL()
		secret := os.Getenv("INTERNAL_AI_SHARED_SECRET")
		if base == "" || secret == "" {
			return restoreAndRespond(503, "ERR_AMEBO_PROVIDER_UNAVAILABLE")
		}
		requestBody, err := json.Marshal(map[string]any{
			"message":  in.Message,
			"language": in.Language,
			"persona":  persona,
			"client_context": map[string]string{
				"device":       clientHint(c.Get("X-Client-Device"), "mobile", "tablet", "desktop"),
				"viewport":     clientHint(c.Get("X-Client-Viewport"), "compact", "regular", "wide"),
				"window_state": clientHint(c.Get("X-Client-Window"), "visible", "hidden"),
			},
		})
		if err != nil {
			return restoreAndRespond(503, "ERR_AMEBO_PROVIDER_UNAVAILABLE")
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/ai/v1/chat", bytes.NewReader(requestBody))
		if err != nil {
			return restoreAndRespond(503, "ERR_AMEBO_PROVIDER_UNAVAILABLE")
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Internal-Secret", secret)
		resp, err := (&http.Client{Timeout: 60 * time.Second}).Do(req)
		if err != nil {
			if errors.Is(err, context.DeadlineExceeded) {
				return restoreAndRespond(504, "ERR_AMEBO_PROVIDER_TIMEOUT")
			}
			return restoreAndRespond(503, "ERR_AMEBO_PROVIDER_UNAVAILABLE")
		}
		defer resp.Body.Close()
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		if resp.StatusCode == http.StatusServiceUnavailable {
			return restoreAndRespond(503, "ERR_AMEBO_PROVIDER_UNAVAILABLE")
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return restoreAndRespond(502, "ERR_AMEBO_PROVIDER_FAILED")
		}
		var output struct {
			Reply string `json:"reply"`
		}
		if json.Unmarshal(raw, &output) != nil || strings.TrimSpace(output.Reply) == "" {
			return restoreAndRespond(502, "ERR_AMEBO_PROVIDER_FAILED")
		}
		return c.JSON(fiber.Map{"reply": output.Reply, "tokens_remaining_free": max(0, free-boolInt(free > 0)), "tokens_remaining_purchased": max(0, purchased-boolInt(free <= 0)), "free_expires_at": expires, "token_cost": 1})
	})

	secure.Post("/amebo/voice", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		language := strings.ToUpper(strings.TrimSpace(c.FormValue("language")))
		if language == "" {
			language = "PCM"
		}
		if !map[string]bool{"EN": true, "YO": true, "HA": true, "IG": true, "PCM": true}[language] {
			return c.Status(422).JSON(errJSON("ERR_AMEBO_REQUEST_INVALID"))
		}

		fileHeader, err := c.FormFile("audio")
		if err != nil || fileHeader.Size <= 0 {
			return c.Status(422).JSON(errJSON("ERR_AMEBO_AUDIO_INVALID"))
		}
		if fileHeader.Size > ameboVoiceMaxBytes {
			return c.Status(413).JSON(errJSON("ERR_AMEBO_AUDIO_TOO_LARGE"))
		}
		filename, mediaType, supported := ameboAudioFormat(fileHeader.Header.Get("Content-Type"))
		if !supported {
			return c.Status(415).JSON(errJSON("ERR_AMEBO_AUDIO_TYPE_INVALID"))
		}

		audioFile, err := fileHeader.Open()
		if err != nil {
			return c.Status(400).JSON(errJSON("ERR_AMEBO_AUDIO_INVALID"))
		}
		defer audioFile.Close()
		audioBytes, err := io.ReadAll(io.LimitReader(audioFile, ameboVoiceMaxBytes+1))
		if err != nil {
			return c.Status(400).JSON(errJSON("ERR_AMEBO_AUDIO_INVALID"))
		}
		if len(audioBytes) == 0 {
			return c.Status(422).JSON(errJSON("ERR_AMEBO_AUDIO_INVALID"))
		}
		if int64(len(audioBytes)) > ameboVoiceMaxBytes {
			return c.Status(413).JSON(errJSON("ERR_AMEBO_AUDIO_TOO_LARGE"))
		}

		persona := map[string]string{"PASSENGER": "passenger", "DRIVER": "driver", "BIKER": "biker", "DISPATCH_RIDER": "dispatch_rider", "PARK_OPERATOR": "operator", "DISPATCHER": "operator"}[me.Role]
		if persona == "" {
			persona = "passenger"
		}
		base := ameboServiceBaseURL()
		secret := os.Getenv("INTERNAL_AI_SHARED_SECRET")
		if base == "" || secret == "" {
			return c.Status(503).JSON(errJSON("ERR_AMEBO_PROVIDER_UNAVAILABLE"))
		}

		clientDevice := clientHint(c.Get("X-Client-Device"), "mobile", "tablet", "desktop")
		clientViewport := clientHint(c.Get("X-Client-Viewport"), "compact", "regular", "wide")
		clientWindow := clientHint(c.Get("X-Client-Window"), "visible", "hidden")
		payload, contentType, err := ameboVoicePayload(audioBytes, filename, mediaType, language, persona, clientDevice, clientViewport, clientWindow)
		if err != nil {
			return c.Status(500).JSON(errJSON("ERR_AMEBO_REQUEST_FAILED"))
		}

		reservation, err := reserveAmeboTokens(c.UserContext(), db, me.UserID, 2)
		if errors.Is(err, errAmeboInsufficientTokens) {
			return c.Status(402).JSON(errJSON("ERR_AMEBO_INSUFFICIENT_TOKENS"))
		}
		if err != nil {
			log.Printf("amebo voice token reservation failed: %v", err)
			return c.Status(503).JSON(errJSON("ERR_AMEBO_TOKEN_DEBIT_FAILED"))
		}
		restoreAndRespond := func(status int, code string) error {
			if restoreErr := restoreAmeboTokens(db, me.UserID, reservation); restoreErr != nil {
				log.Printf("amebo voice token restoration failed: %v", restoreErr)
				return c.Status(503).JSON(errJSON("ERR_AMEBO_TOKEN_RESTORE_FAILED"))
			}
			return c.Status(status).JSON(errJSON(code))
		}

		req, err := http.NewRequestWithContext(c.UserContext(), http.MethodPost, base+"/ai/v1/voice", payload)
		if err != nil {
			return restoreAndRespond(503, "ERR_AMEBO_PROVIDER_UNAVAILABLE")
		}
		req.Header.Set("Content-Type", contentType)
		req.Header.Set("X-Internal-Secret", secret)
		resp, err := (&http.Client{Timeout: 60 * time.Second}).Do(req)
		if err != nil {
			if errors.Is(err, context.DeadlineExceeded) {
				return restoreAndRespond(504, "ERR_AMEBO_PROVIDER_TIMEOUT")
			}
			return restoreAndRespond(503, "ERR_AMEBO_PROVIDER_UNAVAILABLE")
		}
		defer resp.Body.Close()
		if resp.StatusCode == http.StatusServiceUnavailable {
			return restoreAndRespond(503, "ERR_AMEBO_PROVIDER_UNAVAILABLE")
		}
		raw, err := io.ReadAll(io.LimitReader(resp.Body, (1<<20)+1))
		if err != nil || len(raw) > 1<<20 {
			return restoreAndRespond(502, "ERR_AMEBO_PROVIDER_FAILED")
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return restoreAndRespond(502, "ERR_AMEBO_PROVIDER_FAILED")
		}
		var output struct {
			Transcription string `json:"transcription"`
			Reply         string `json:"reply"`
		}
		if json.Unmarshal(raw, &output) != nil || strings.TrimSpace(output.Transcription) == "" || len(output.Transcription) > 4000 || strings.TrimSpace(output.Reply) == "" {
			return restoreAndRespond(502, "ERR_AMEBO_PROVIDER_FAILED")
		}
		return c.JSON(fiber.Map{
			"transcription":              output.Transcription,
			"reply":                      output.Reply,
			"tokens_remaining_free":      reservation.FreeRemaining,
			"tokens_remaining_purchased": reservation.PurchasedRemaining,
			"free_expires_at":            reservation.FreeExpiresAt,
			"token_cost":                 2,
		})
	})
}

func ameboServiceBaseURL() string {
	base := strings.TrimSpace(os.Getenv("AMEBO_BASE_URL"))
	if base == "" {
		base = strings.TrimSpace(os.Getenv("AI_SERVICE_URL"))
	}
	base = strings.TrimRight(base, "/")
	return strings.TrimSuffix(base, "/ai/v1")
}

func reserveAmeboTokens(ctx context.Context, db *pgxpool.Pool, userID string, cost int) (ameboTokenReservation, error) {
	if cost <= 0 {
		return ameboTokenReservation{}, fmt.Errorf("reserve amebo tokens: invalid cost %d", cost)
	}
	grant := ameboDailyGrant(ctx, db, userID)
	tx, err := db.Begin(ctx)
	if err != nil {
		return ameboTokenReservation{}, fmt.Errorf("begin amebo token reservation: %w", err)
	}
	defer tx.Rollback(ctx)

	_, err = tx.Exec(ctx, `INSERT INTO amebo_wallets(user_id,free_tokens,free_expires_at,purchased_tokens) VALUES($1,$2,(date_trunc('day',now() AT TIME ZONE 'Africa/Lagos')+interval '1 day') AT TIME ZONE 'Africa/Lagos',0) ON CONFLICT(user_id) DO NOTHING`, userID, grant)
	if err != nil {
		return ameboTokenReservation{}, fmt.Errorf("initialize amebo wallet: %w", err)
	}
	var free, purchased int
	var expires time.Time
	var freeActive bool
	if err = tx.QueryRow(ctx, `SELECT free_tokens,purchased_tokens,free_expires_at,free_expires_at>now() FROM amebo_wallets WHERE user_id=$1 FOR UPDATE`, userID).Scan(&free, &purchased, &expires, &freeActive); err != nil {
		return ameboTokenReservation{}, fmt.Errorf("lock amebo wallet: %w", err)
	}
	if !freeActive {
		if err = tx.QueryRow(ctx, `UPDATE amebo_wallets SET free_tokens=$2,free_expires_at=(date_trunc('day',now() AT TIME ZONE 'Africa/Lagos')+interval '1 day') AT TIME ZONE 'Africa/Lagos' WHERE user_id=$1 RETURNING free_tokens,free_expires_at`, userID, grant).Scan(&free, &expires); err != nil {
			return ameboTokenReservation{}, fmt.Errorf("refresh amebo daily tokens: %w", err)
		}
	}
	freeUsed, purchasedUsed, enough := allocateAmeboTokens(free, purchased, cost)
	if !enough {
		return ameboTokenReservation{}, errAmeboInsufficientTokens
	}
	if _, err = tx.Exec(ctx, `UPDATE amebo_wallets SET free_tokens=free_tokens-$2,purchased_tokens=purchased_tokens-$3 WHERE user_id=$1`, userID, freeUsed, purchasedUsed); err != nil {
		return ameboTokenReservation{}, fmt.Errorf("debit amebo tokens: %w", err)
	}
	if err = tx.Commit(ctx); err != nil {
		return ameboTokenReservation{}, fmt.Errorf("commit amebo token reservation: %w", err)
	}
	return ameboTokenReservation{
		FreeUsed:           freeUsed,
		PurchasedUsed:      purchasedUsed,
		FreeRemaining:      max(0, free-freeUsed),
		PurchasedRemaining: max(0, purchased-purchasedUsed),
		FreeExpiresAt:      expires,
	}, nil
}

func allocateAmeboTokens(free, purchased, cost int) (int, int, bool) {
	if free < 0 || purchased < 0 || cost <= 0 {
		return 0, 0, false
	}
	freeUsed := min(free, cost)
	purchasedUsed := cost - freeUsed
	if purchased < purchasedUsed {
		return 0, 0, false
	}
	return freeUsed, purchasedUsed, true
}

func ameboAudioFormat(contentType string) (string, string, bool) {
	mediaType, _, err := mime.ParseMediaType(contentType)
	if err != nil {
		return "", "", false
	}
	filename, ok := ameboAudioFiles[strings.ToLower(mediaType)]
	if !ok {
		return "", "", false
	}
	return filename, strings.ToLower(mediaType), true
}

func ameboVoicePayload(audio []byte, filename, mediaType, language, persona, device, viewport, windowState string) (*bytes.Buffer, string, error) {
	payload := &bytes.Buffer{}
	writer := multipart.NewWriter(payload)
	header := make(textproto.MIMEHeader)
	header.Set("Content-Disposition", mime.FormatMediaType("form-data", map[string]string{"name": "audio", "filename": filename}))
	header.Set("Content-Type", mediaType)
	part, err := writer.CreatePart(header)
	if err != nil {
		return nil, "", fmt.Errorf("create amebo audio part: %w", err)
	}
	if _, err = part.Write(audio); err != nil {
		return nil, "", fmt.Errorf("write amebo audio part: %w", err)
	}
	if err = writer.WriteField("language", language); err != nil {
		return nil, "", fmt.Errorf("write amebo language: %w", err)
	}
	if err = writer.WriteField("persona", persona); err != nil {
		return nil, "", fmt.Errorf("write amebo persona: %w", err)
	}
	if err = writer.WriteField("client_device", device); err != nil {
		return nil, "", fmt.Errorf("write amebo client device: %w", err)
	}
	if err = writer.WriteField("client_viewport", viewport); err != nil {
		return nil, "", fmt.Errorf("write amebo client viewport: %w", err)
	}
	if err = writer.WriteField("client_window_state", windowState); err != nil {
		return nil, "", fmt.Errorf("write amebo client window state: %w", err)
	}
	if err = writer.Close(); err != nil {
		return nil, "", fmt.Errorf("close amebo voice payload: %w", err)
	}

	return payload, writer.FormDataContentType(), nil
}

func clientHint(value string, allowed ...string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	for _, candidate := range allowed {
		if value == candidate {
			return value
		}
	}
	return "unknown"
}

func restoreAmeboTokens(db *pgxpool.Pool, userID string, reservation ameboTokenReservation) error {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	tx, err := db.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin amebo token restoration: %w", err)
	}
	defer tx.Rollback(ctx)
	tag, err := tx.Exec(ctx, `UPDATE amebo_wallets SET free_tokens=free_tokens+CASE WHEN free_expires_at>now() THEN $2 ELSE 0 END,purchased_tokens=purchased_tokens+$3 WHERE user_id=$1`, userID, reservation.FreeUsed, reservation.PurchasedUsed)
	if err != nil {
		return fmt.Errorf("restore amebo tokens: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return errors.New("restore amebo tokens: wallet not found")
	}
	if err = tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit amebo token restoration: %w", err)
	}
	return nil
}

func ameboDailyGrant(ctx context.Context, db *pgxpool.Pool, userID string) int {
	var plan string
	err := db.QueryRow(ctx, `SELECT plan_id FROM subscriptions WHERE user_id=$1 AND status='ACTIVE' AND (ends_at IS NULL OR ends_at>now()) ORDER BY starts_at DESC LIMIT 1`, userID).Scan(&plan)
	if err != nil {
		return 10
	}
	switch plan {
	case "swift_pass":
		return 25
	case "executive_club":
		return 40
	case "sovereign_60k", "passenger_lifetime":
		return 50
	case "pro_5k":
		return 35
	default:
		return 10
	}
}

func boolInt(v bool) int {
	if v {
		return 1
	}
	return 0
}
func restoreAmeboToken(db *pgxpool.Pool, userID string, free bool) error {
	reservation := ameboTokenReservation{PurchasedUsed: 1}
	if free {
		reservation.FreeUsed = 1
		reservation.PurchasedUsed = 0
	}
	return restoreAmeboTokens(db, userID, reservation)
}
