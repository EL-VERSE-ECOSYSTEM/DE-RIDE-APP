package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Payouts are deliberately two-phase: the wallet is debited when a request is
// created, an admin approves it, then a worker submits it to Paystack. Only
// provider webhooks or provider reconciliation settle the final status.
const (
	withdrawalMinNaira = 1_000
	withdrawalMaxNaira = 5_000_000
	// The platform charges a flat ₦30 per payout. The wallet is debited
	// amount+fee and the bank receives amount.
	withdrawalFeeNaira       = 30
	walletPINMinLength       = 4
	walletPINMaxLength       = 6
	walletPINMaxAttempts     = 3
	walletPINLockoutDuration = 15 * time.Minute
	walletPINSecuritySubject = "DE RIDE wallet security alert"
)

type walletPINState string

const (
	walletPINOK        walletPINState = "OK"
	walletPINNotSet    walletPINState = "NOT_SET"
	walletPINInvalid   walletPINState = "INVALID"
	walletPINLocked    walletPINState = "LOCKED"
	walletWalletLocked walletPINState = "WALLET_LOCKED"
)

type walletPINCheck struct {
	State             walletPINState
	AttemptsRemaining int
	RetryAfterSeconds int64
	LockedUntil       *time.Time
}

// validWalletPIN accepts any 4-6 digit PIN. Weak-PIN guidance belongs in the
// UI, not in validation, so users are never blocked from a spec-valid PIN.
func validWalletPIN(pin string) bool {
	if len(pin) < walletPINMinLength || len(pin) > walletPINMaxLength {
		return false
	}
	for _, r := range pin {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

func walletPINLockSeconds(until time.Time, now time.Time) int64 {
	if !until.After(now) {
		return 0
	}
	seconds := int64((until.Sub(now) + time.Second - 1) / time.Second)
	if seconds < 1 {
		return 1
	}
	return seconds
}

func sendWalletSecurityEmail(to string, lockedUntil time.Time) error {
	body := fmt.Sprintf(
		"We blocked new wallet withdrawals for your DE RIDE account after three incorrect withdrawal PIN attempts.\n\nWithdrawals will be available again after %s (WAT). If this was not you, reset your account password and wallet PIN immediately, then contact support.\n\nIf you did not attempt a withdrawal, ignore this message. Your wallet balance was not changed.",
		lockedUntil.In(time.FixedZone("WAT", 60*60)).Format("2 Jan 2006 15:04"),
	)
	return sendTransactionalEmail(to, walletPINSecuritySubject, body)
}

// verifyWalletPIN performs a constant-time PIN check and owns the brute-force
// lockout state. It deliberately commits its own transaction so failed-attempt
// counters survive when the surrounding withdrawal transaction rolls back.
func verifyWalletPIN(ctx context.Context, db *pgxpool.Pool, userID, pin string, requireUnlocked bool) (walletPINCheck, error) {
	tx, err := db.Begin(ctx)
	if err != nil {
		return walletPINCheck{}, err
	}
	defer tx.Rollback(ctx)

	var hash *string
	var locked bool
	var failed int
	var lockedUntil *time.Time
	var email *string
	err = tx.QueryRow(ctx, `SELECT wallet_pin_hash,is_wallet_locked,wallet_pin_failed_attempts,wallet_pin_locked_until,email FROM users WHERE id=$1 FOR UPDATE`, userID).Scan(&hash, &locked, &failed, &lockedUntil, &email)
	if err != nil {
		return walletPINCheck{}, err
	}
	now := time.Now()
	if requireUnlocked && locked {
		_ = tx.Commit(ctx)
		return walletPINCheck{State: walletWalletLocked}, nil
	}
	if lockedUntil != nil && lockedUntil.After(now) {
		_ = tx.Commit(ctx)
		return walletPINCheck{State: walletPINLocked, RetryAfterSeconds: walletPINLockSeconds(*lockedUntil, now), LockedUntil: lockedUntil}, nil
	}
	if hash == nil || strings.TrimSpace(*hash) == "" {
		_ = tx.Commit(ctx)
		return walletPINCheck{State: walletPINNotSet}, nil
	}
	if !verifyPassword(pin, *hash) {
		failed++
		if failed >= walletPINMaxAttempts {
			until := now.Add(walletPINLockoutDuration)
			if _, err = tx.Exec(ctx, `UPDATE users SET wallet_pin_failed_attempts=0,wallet_pin_locked_until=$2,updated_at=now() WHERE id=$1`, userID, until); err != nil {
				return walletPINCheck{}, err
			}
			if err = tx.Commit(ctx); err != nil {
				return walletPINCheck{}, err
			}
			if email != nil && strings.TrimSpace(*email) != "" {
				go func(to string) { _ = sendWalletSecurityEmail(to, until) }(strings.TrimSpace(*email))
			}
			return walletPINCheck{State: walletPINLocked, RetryAfterSeconds: walletPINLockSeconds(until, now), LockedUntil: &until}, nil
		}
		if _, err = tx.Exec(ctx, `UPDATE users SET wallet_pin_failed_attempts=$2,updated_at=now() WHERE id=$1`, userID, failed); err != nil {
			return walletPINCheck{}, err
		}
		if err = tx.Commit(ctx); err != nil {
			return walletPINCheck{}, err
		}
		return walletPINCheck{State: walletPINInvalid, AttemptsRemaining: walletPINMaxAttempts - failed}, nil
	}
	if _, err = tx.Exec(ctx, `UPDATE users SET wallet_pin_failed_attempts=0,wallet_pin_locked_until=NULL,updated_at=now() WHERE id=$1`, userID); err != nil {
		return walletPINCheck{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return walletPINCheck{}, err
	}
	return walletPINCheck{State: walletPINOK}, nil
}

func walletPINError(c *fiber.Ctx, check walletPINCheck) error {
	switch check.State {
	case walletWalletLocked:
		return c.Status(403).JSON(fiber.Map{"error": "ERR_WALLET_LOCKED", "message": "This wallet is locked. Unlock it before withdrawing.", "is_wallet_locked": true})
	case walletPINLocked:
		return c.Status(429).JSON(fiber.Map{"error": "ERR_WALLET_PIN_LOCKED", "message": "Too many incorrect PIN attempts. Withdrawals are paused for 15 minutes.", "retry_after_seconds": check.RetryAfterSeconds, "locked_until": check.LockedUntil})
	case walletPINNotSet:
		return c.Status(409).JSON(fiber.Map{"error": "ERR_WALLET_PIN_NOT_SET", "message": "Set a withdrawal PIN before withdrawing funds.", "pin_set": false})
	case walletPINInvalid:
		return c.Status(403).JSON(fiber.Map{"error": "ERR_WALLET_PIN_INVALID", "message": "That withdrawal PIN is incorrect.", "attempts_remaining": check.AttemptsRemaining})
	default:
		return c.Status(400).JSON(errJSON("ERR_WALLET_PIN_INVALID"))
	}
}

type paystackBank struct {
	ID                      int64      `json:"id"`
	Name                    string     `json:"name"`
	Slug                    string     `json:"slug"`
	Code                    string     `json:"code"`
	Longcode                string     `json:"longcode"`
	Type                    string     `json:"type"`
	Currency                string     `json:"currency"`
	Country                 string     `json:"country"`
	Active                  bool       `json:"active"`
	SupportsTransfer        bool       `json:"supports_transfer"`
	AvailableForDirectDebit bool       `json:"available_for_direct_debit"`
	PayWithBank             bool       `json:"pay_with_bank"`
	IsDeleted               bool       `json:"is_deleted"`
	ProviderCreatedAt       *time.Time `json:"createdAt"`
	ProviderUpdatedAt       *time.Time `json:"updatedAt"`
}

type paystackBankListResponse struct {
	Status  bool           `json:"status"`
	Message string         `json:"message"`
	Data    []paystackBank `json:"data"`
}

type paystackResolveData struct {
	AccountNumber string `json:"account_number"`
	AccountName   string `json:"account_name"`
	BankCode      string `json:"bank_code"`
	BankName      string `json:"bank_name"`
}

type paystackRecipientData struct {
	RecipientCode string `json:"recipient_code"`
	Name          string `json:"name"`
	AccountNumber string `json:"account_number"`
	BankCode      string `json:"bank_code"`
}

type paystackTransferData struct {
	ID           string `json:"id"`
	TransferCode string `json:"transfer_code"`
	Reference    string `json:"reference"`
	Status       string `json:"status"`
	Amount       int64  `json:"amount"`
	Currency     string `json:"currency"`
}

type paystackEnvelope struct {
	Status  bool            `json:"status"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data"`
}

var paystackBankCache struct {
	mu      sync.Mutex
	expires time.Time
	banks   []paystackBank
}

func paystackBaseURL() string {
	base := strings.TrimSpace(os.Getenv("PAYSTACK_API_BASE_URL"))
	if base == "" {
		base = "https://api.paystack.co"
	}
	return strings.TrimRight(base, "/")
}

func normalizeAccountNumber(value string) string {
	var digits strings.Builder
	for _, r := range value {
		if r >= '0' && r <= '9' {
			digits.WriteRune(r)
		}
	}
	return digits.String()
}

func accountNumberHash(accountNumber string) string {
	digest := sha256.Sum256([]byte(accountNumber))
	return hex.EncodeToString(digest[:])
}

func validBankCode(code string) bool {
	if len(code) < 3 || len(code) > 10 {
		return false
	}
	for _, r := range code {
		if (r < 'A' || r > 'Z') && (r < 'a' || r > 'z') && (r < '0' || r > '9') {
			return false
		}
	}
	return true
}

func validWithdrawalAmount(amount int64) bool {
	return amount >= withdrawalMinNaira && amount <= withdrawalMaxNaira
}

func withdrawalReference(id string) string {
	return "WD-" + strings.ToUpper(strings.ReplaceAll(id, "-", ""))
}

func withdrawalIdempotencyKey(userID, clientKey string) string {
	return userID + ":" + clientKey
}

func normalizeTransferStatus(status string) string {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "success", "successful":
		return "SUCCESS"
	case "failed", "failure":
		return "FAILED"
	case "reversed", "reversal":
		return "REVERSED"
	case "pending", "processing":
		return "PENDING"
	default:
		return strings.ToUpper(strings.TrimSpace(status))
	}
}

func paystackRequest(ctx context.Context, method, path string, body, out any, idempotencyKey string) error {
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, paystackBaseURL()+path, reader)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+os.Getenv("PAYSTACK_SECRET_KEY"))
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")
	if idempotencyKey != "" {
		req.Header.Set("Idempotency-Key", idempotencyKey)
	}
	response, err := (&http.Client{Timeout: 15 * time.Second}).Do(req)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if err != nil {
		return err
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("paystack returned HTTP %d: %s", response.StatusCode, strings.TrimSpace(string(raw)))
	}
	var envelope paystackEnvelope
	if err = json.Unmarshal(raw, &envelope); err != nil {
		return err
	}
	if !envelope.Status {
		return fmt.Errorf("paystack rejected request: %s", envelope.Message)
	}
	if out == nil {
		return nil
	}
	if len(envelope.Data) == 0 {
		return fmt.Errorf("paystack returned an empty payload")
	}
	return json.Unmarshal(envelope.Data, out)
}

const paystackBankPageSize = 500

func paystackBanks(ctx context.Context) ([]paystackBank, error) {
	paystackBankCache.mu.Lock()
	if len(paystackBankCache.banks) > 0 && time.Now().Before(paystackBankCache.expires) {
		banks := append([]paystackBank(nil), paystackBankCache.banks...)
		paystackBankCache.mu.Unlock()
		return banks, nil
	}
	paystackBankCache.mu.Unlock()

	var all []paystackBank
	for page := 1; page <= 10; page++ {
		var response paystackBankListResponse
		path := fmt.Sprintf("/bank?currency=NGN&perPage=%d&page=%d", paystackBankPageSize, page)
		if err := paystackRequest(ctx, http.MethodGet, path, nil, &response, ""); err != nil {
			paystackBankCache.mu.Lock()
			stale := append([]paystackBank(nil), paystackBankCache.banks...)
			paystackBankCache.mu.Unlock()
			if len(stale) > 0 {
				return stale, nil // stay usable if Paystack is briefly unavailable
			}
			return nil, err
		}
		all = append(all, response.Data...)
		if len(response.Data) < paystackBankPageSize {
			break
		}
	}
	if len(all) == 0 {
		return nil, fmt.Errorf("paystack returned no NGN banks")
	}
	paystackBankCache.mu.Lock()
	paystackBankCache.banks = append([]paystackBank(nil), all...)
	paystackBankCache.expires = time.Now().Add(6 * time.Hour)
	banks := append([]paystackBank(nil), all...)
	paystackBankCache.mu.Unlock()
	return banks, nil
}

func bankNameForCode(banks []paystackBank, code string) string {
	for _, bank := range banks {
		if bank.Code == code {
			return bank.Name
		}
	}
	return strings.ToUpper(code)
}

func resolveBankAccount(ctx context.Context, accountNumber, bankCode string) (string, string, error) {
	path := "/bank/resolve?account_number=" + url.QueryEscape(accountNumber) + "&bank_code=" + url.QueryEscape(bankCode)
	var resolved paystackResolveData
	if err := paystackRequest(ctx, http.MethodGet, path, nil, &resolved, ""); err != nil {
		return "", "", err
	}
	if strings.TrimSpace(resolved.AccountName) == "" {
		return "", "", fmt.Errorf("paystack did not return an account name")
	}
	if resolved.BankCode != "" && strings.EqualFold(resolved.BankCode, bankCode) == false {
		return "", "", fmt.Errorf("paystack resolved a different bank")
	}
	bankName := strings.TrimSpace(resolved.BankName)
	if bankName == "" {
		if banks, err := paystackBanks(ctx); err == nil {
			bankName = bankNameForCode(banks, bankCode)
		}
	}
	if bankName == "" {
		bankName = strings.ToUpper(bankCode)
	}
	return strings.TrimSpace(resolved.AccountName), bankName, nil
}

func createTransferRecipient(ctx context.Context, accountNumber, bankCode, accountName string) (string, error) {
	var created paystackRecipientData
	requestBody := map[string]any{
		"type":           "NUBAN",
		"name":           accountName,
		"account_number": accountNumber,
		"bank_code":      bankCode,
		"currency":       "NGN",
		"metadata":       map[string]any{"platform": "DE RIDE"},
	}
	if err := paystackRequest(ctx, http.MethodPost, "/transferrecipient", requestBody, &created, ""); err != nil {
		return "", err
	}
	if strings.TrimSpace(created.RecipientCode) == "" {
		return "", fmt.Errorf("paystack did not return a recipient code")
	}
	return created.RecipientCode, nil
}

func initiateWithdrawalTransfer(ctx context.Context, reference string, amountNaira int64, recipientCode string, metadata map[string]any) (string, string, error) {
	var created paystackTransferData
	requestBody := map[string]any{
		"source":    "balance",
		"amount":    amountNaira * 100,
		"recipient": recipientCode,
		"reference": reference,
		"reason":    "DE RIDE wallet withdrawal",
		"currency":  "NGN",
		"metadata":  metadata,
	}
	if err := paystackRequest(ctx, http.MethodPost, "/transfer", requestBody, &created, reference); err != nil {
		return "", "", err
	}
	status := normalizeTransferStatus(created.Status)
	if status == "" {
		status = "PENDING"
	}
	return created.TransferCode, status, nil
}

func verifyPaystackTransfer(ctx context.Context, reference string) (string, error) {
	var listed struct {
		Data []paystackTransferData `json:"data"`
	}
	if err := paystackRequest(ctx, http.MethodGet, "/transfer?reference="+url.QueryEscape(reference), nil, &listed, ""); err == nil {
		for _, transfer := range listed.Data {
			if transfer.Reference == reference || reference == "" {
				status := normalizeTransferStatus(transfer.Status)
				if status != "" {
					return status, nil
				}
			}
		}
	}
	var single struct {
		Data paystackTransferData `json:"data"`
	}
	if err := paystackRequest(ctx, http.MethodGet, "/transfer/"+url.PathEscape(reference), nil, &single, ""); err != nil {
		return "", err
	}
	status := normalizeTransferStatus(single.Data.Status)
	if status == "" {
		return "", fmt.Errorf("paystack returned no transfer status")
	}
	return status, nil
}

func requirePaystack() bool {
	return strings.TrimSpace(os.Getenv("PAYSTACK_SECRET_KEY")) != ""
}

func registerWithdrawalRoutes(secure fiber.Router, db *pgxpool.Pool) {
	secure.Get("/banks", func(c *fiber.Ctx) error {
		banks, synced, err := ensureBankCatalog(c.UserContext(), db)
		if err != nil || len(banks) == 0 {
			return c.Status(503).JSON(errJSON("ERR_BANK_LIST_UNAVAILABLE"))
		}
		var syncedAt any
		if !synced.IsZero() {
			syncedAt = synced.UTC().Format(time.RFC3339)
		}
		return c.JSON(fiber.Map{
			"banks": banks, "count": len(banks),
			"source": "neon", "synced_at": syncedAt,
		})
	})

	secure.Post("/wallet/bank-accounts/resolve", func(c *fiber.Ctx) error {
		if !requirePaystack() {
			return c.Status(503).JSON(errJSON("ERR_PAYMENT_SERVICE_NOT_CONFIGURED"))
		}
		var req struct {
			AccountNumber string `json:"account_number"`
			BankCode      string `json:"bank_code"`
		}
		if err := c.BodyParser(&req); err != nil {
			return c.Status(400).JSON(errJSON("ERR_BANK_DETAILS_INVALID"))
		}
		accountNumber := normalizeAccountNumber(req.AccountNumber)
		bankCode := strings.ToUpper(strings.TrimSpace(req.BankCode))
		if len(accountNumber) != 10 || !validBankCode(bankCode) {
			return c.Status(422).JSON(errJSON("ERR_BANK_DETAILS_INVALID"))
		}
		accountName, bankName, err := resolveBankAccount(c.UserContext(), accountNumber, bankCode)
		if err != nil {
			return c.Status(502).JSON(errJSON("ERR_BANK_RESOLUTION_FAILED"))
		}
		return c.JSON(fiber.Map{
			"account_name": accountName,
			"bank_code":    bankCode,
			"bank_name":    bankName,
			"last4":        accountNumber[len(accountNumber)-4:],
		})
	})

	secure.Post("/wallet/bank-accounts", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		if !requirePaystack() {
			return c.Status(503).JSON(errJSON("ERR_PAYMENT_SERVICE_NOT_CONFIGURED"))
		}
		var req struct {
			AccountNumber string `json:"account_number"`
			BankCode      string `json:"bank_code"`
			AccountName   string `json:"account_name"`
			IsDefault     bool   `json:"is_default"`
		}
		if err := c.BodyParser(&req); err != nil {
			return c.Status(400).JSON(errJSON("ERR_BANK_DETAILS_INVALID"))
		}
		accountNumber := normalizeAccountNumber(req.AccountNumber)
		bankCode := strings.ToUpper(strings.TrimSpace(req.BankCode))
		if len(accountNumber) != 10 || !validBankCode(bankCode) {
			return c.Status(422).JSON(errJSON("ERR_BANK_DETAILS_INVALID"))
		}
		accountName, bankName, err := resolveBankAccount(c.UserContext(), accountNumber, bankCode)
		if err != nil {
			return c.Status(502).JSON(errJSON("ERR_BANK_RESOLUTION_FAILED"))
		}
		recipientCode, err := createTransferRecipient(c.UserContext(), accountNumber, bankCode, accountName)
		if err != nil {
			return c.Status(502).JSON(errJSON("ERR_TRANSFER_RECIPIENT_FAILED"))
		}

		tx, err := db.Begin(c.UserContext())
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		defer tx.Rollback(c.UserContext())
		if req.IsDefault {
			if _, err = tx.Exec(c.UserContext(), `UPDATE bank_accounts SET is_default=false,updated_at=now() WHERE user_id=$1`, me.UserID); err != nil {
				return c.Status(500).JSON(errJSON("ERR_BANK_ACCOUNT_SAVE_FAILED"))
			}
		}
		var id string
		err = tx.QueryRow(c.UserContext(), `
			INSERT INTO bank_accounts(user_id,bank_code,bank_name,account_number_last4,account_number_hash,account_name,recipient_code,status,is_default,verified_at)
			VALUES($1,$2,$3,$4,$5,$6,$7,'VERIFIED',$8,now())
			ON CONFLICT (user_id,bank_code,account_number_hash) DO UPDATE SET
				account_name=EXCLUDED.account_name,
				bank_name=EXCLUDED.bank_name,
				recipient_code=EXCLUDED.recipient_code,
				status='VERIFIED',
				is_default=EXCLUDED.is_default OR bank_accounts.is_default,
				verified_at=now(),
				updated_at=now()
			RETURNING id`, me.UserID, bankCode, bankName, accountNumber[len(accountNumber)-4:], accountNumberHash(accountNumber), accountName, recipientCode, req.IsDefault).Scan(&id)
		if err != nil {
			return c.Status(500).JSON(errJSON("ERR_BANK_ACCOUNT_SAVE_FAILED"))
		}
		if err = tx.Commit(c.UserContext()); err != nil {
			return c.Status(500).JSON(errJSON("ERR_BANK_ACCOUNT_COMMIT_FAILED"))
		}
		return c.Status(201).JSON(fiber.Map{
			"id": id, "bank_code": bankCode, "bank_name": bankName,
			"account_name": accountName, "last4": accountNumber[len(accountNumber)-4:],
			"is_default": req.IsDefault, "status": "VERIFIED",
		})
	})

	secure.Get("/wallet/bank-accounts", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		rows, err := db.Query(c.UserContext(), `SELECT id,bank_code,bank_name,account_number_last4,account_name,status,is_default,created_at FROM bank_accounts WHERE user_id=$1 AND status<>'INACTIVE' ORDER BY is_default DESC,created_at DESC`, me.UserID)
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		defer rows.Close()
		accounts := make([]fiber.Map, 0)
		for rows.Next() {
			var id, bankCode, bankName, last4, accountName, status string
			var isDefault bool
			var createdAt time.Time
			if err = rows.Scan(&id, &bankCode, &bankName, &last4, &accountName, &status, &isDefault, &createdAt); err != nil {
				return c.Status(500).JSON(errJSON("ERR_DATABASE_QUERY"))
			}
			accounts = append(accounts, fiber.Map{
				"id": id, "bank_code": bankCode, "bank_name": bankName,
				"last4": last4, "account_name": accountName, "status": status,
				"is_default": isDefault, "created_at": createdAt,
			})
		}
		return c.JSON(fiber.Map{"bank_accounts": accounts})
	})

	walletSecurityState := func(ctx context.Context, userID string) (fiber.Map, error) {
		var pinSet, locked, emailAlerts bool
		var lockedUntil *time.Time
		var pinLockedUntil *time.Time
		if err := db.QueryRow(ctx, `SELECT wallet_pin_hash IS NOT NULL,is_wallet_locked,wallet_pin_locked_until,email_alerts FROM users WHERE id=$1`, userID).
			Scan(&pinSet, &locked, &pinLockedUntil, &emailAlerts); err != nil {
			return nil, err
		}
		lockedUntil = pinLockedUntil
		return fiber.Map{
			"pin_set": pinSet, "is_wallet_locked": locked,
			"wallet_pin_locked_until": lockedUntil, "email_alerts": emailAlerts,
			"withdrawal_fee_ngn": withdrawalFeeNaira,
			"min_withdrawal_ngn": withdrawalMinNaira, "max_withdrawal_ngn": withdrawalMaxNaira,
		}, nil
	}

	secure.Get("/wallet/security", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		state, err := walletSecurityState(c.UserContext(), me.UserID)
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_WALLET_UNAVAILABLE"))
		}
		return c.JSON(state)
	})

	secure.Post("/wallet/set-pin", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		var req struct {
			Pin        string `json:"pin"`
			CurrentPin string `json:"current_pin"`
		}
		if err := c.BodyParser(&req); err != nil {
			return c.Status(400).JSON(errJSON("ERR_WALLET_PIN_INVALID"))
		}
		pin := strings.TrimSpace(req.Pin)
		if !validWalletPIN(pin) {
			return c.Status(422).JSON(errJSON("ERR_WALLET_PIN_POLICY"))
		}
		// Verify the current PIN outside the update transaction. verifyWalletPIN
		// owns its row lock and records failed attempts, so changing a PIN uses
		// the same three-strike lockout as a withdrawal instead of allowing an
		// unlimited brute-force loop through this endpoint.
		var existingHash *string
		if err := db.QueryRow(c.UserContext(), `SELECT wallet_pin_hash FROM users WHERE id=$1`, me.UserID).Scan(&existingHash); err != nil {
			return c.Status(404).JSON(errJSON("ERR_USER_NOT_FOUND"))
		}
		previousHash := ""
		if existingHash != nil && strings.TrimSpace(*existingHash) != "" {
			previousHash = *existingHash
			current := strings.TrimSpace(req.CurrentPin)
			if current == "" {
				return c.Status(403).JSON(fiber.Map{"error": "ERR_WALLET_PIN_INVALID", "message": "Enter your current withdrawal PIN to change it."})
			}
			check, err := verifyWalletPIN(c.UserContext(), db, me.UserID, current, false)
			if err != nil {
				return c.Status(503).JSON(errJSON("ERR_WALLET_UNAVAILABLE"))
			}
			if check.State != walletPINOK {
				return walletPINError(c, check)
			}
		}
		newHash, err := hashPassword(pin)
		if err != nil {
			return c.Status(500).JSON(errJSON("ERR_WALLET_PIN_SAVE_FAILED"))
		}
		tx, err := db.Begin(c.UserContext())
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		defer tx.Rollback(c.UserContext())
		var lockedHash *string
		if err = tx.QueryRow(c.UserContext(), `SELECT wallet_pin_hash FROM users WHERE id=$1 FOR UPDATE`, me.UserID).Scan(&lockedHash); err != nil {
			return c.Status(404).JSON(errJSON("ERR_USER_NOT_FOUND"))
		}
		lockedValue := ""
		if lockedHash != nil {
			lockedValue = strings.TrimSpace(*lockedHash)
		}
		if lockedValue != previousHash {
			// Another request changed the PIN while this one was verifying.
			return c.Status(409).JSON(errJSON("ERR_WALLET_PIN_CHANGED"))
		}
		if _, err = tx.Exec(c.UserContext(), `UPDATE users SET wallet_pin_hash=$2,wallet_pin_set_at=now(),wallet_pin_failed_attempts=0,wallet_pin_locked_until=NULL,updated_at=now() WHERE id=$1`, me.UserID, newHash); err != nil {
			return c.Status(500).JSON(errJSON("ERR_WALLET_PIN_SAVE_FAILED"))
		}
		if err = tx.Commit(c.UserContext()); err != nil {
			return c.Status(500).JSON(errJSON("ERR_WALLET_PIN_SAVE_FAILED"))
		}
		state, _ := walletSecurityState(c.UserContext(), me.UserID)
		return c.JSON(state)
	})

	// Forgot-PIN recovery re-authenticates with the account password. The PIN
	// lockout is cleared, but an explicit wallet lock stays in place until the
	// user unlocks it with the new PIN.
	secure.Post("/wallet/pin/reset", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		var req struct {
			Password string `json:"password"`
			Pin      string `json:"pin"`
		}
		if err := c.BodyParser(&req); err != nil {
			return c.Status(400).JSON(errJSON("ERR_WALLET_PIN_INVALID"))
		}
		pin := strings.TrimSpace(req.Pin)
		if !validWalletPIN(pin) {
			return c.Status(422).JSON(errJSON("ERR_WALLET_PIN_POLICY"))
		}
		var passwordHash string
		var email string
		if err := db.QueryRow(c.UserContext(), `SELECT password_hash,email FROM users WHERE id=$1`, me.UserID).Scan(&passwordHash, &email); err != nil {
			return c.Status(404).JSON(errJSON("ERR_USER_NOT_FOUND"))
		}
		// Re-authenticating for a PIN reset shares the sign-in throttle so a
		// stolen session cannot brute-force the account password (and then the
		// wallet PIN) without limit.
		secret := os.Getenv("JWT_ACCESS_SECRET")
		if len(secret) < 32 {
			return c.Status(503).JSON(errJSON("ERR_AUTH_NOT_CONFIGURED"))
		}
		emailHash := authEmailHash(strings.ToLower(strings.TrimSpace(email)), secret)
		var attempts int
		var windowStart time.Time
		if err := db.QueryRow(c.UserContext(), `INSERT INTO auth_login_attempts(email_hash,window_started_at,attempt_count) VALUES($1,now(),1) ON CONFLICT(email_hash) DO UPDATE SET window_started_at=CASE WHEN auth_login_attempts.window_started_at<=now()-interval '15 minutes' THEN now() ELSE auth_login_attempts.window_started_at END,attempt_count=CASE WHEN auth_login_attempts.window_started_at<=now()-interval '15 minutes' THEN 1 ELSE auth_login_attempts.attempt_count+1 END RETURNING attempt_count,window_started_at`, emailHash).Scan(&attempts, &windowStart); err != nil {
			return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
		}
		if attempts > 10 {
			return c.Status(429).JSON(fiber.Map{"error": "ERR_RESET_RATE_LIMITED", "message": "too many PIN reset attempts; try again later", "retry_after_seconds": retryAfterSeconds(windowStart, 15*time.Minute)})
		}
		if strings.TrimSpace(req.Password) == "" || !verifyPassword(req.Password, passwordHash) {
			return c.Status(403).JSON(errJSON("ERR_PASSWORD_INVALID"))
		}
		if _, err := db.Exec(c.UserContext(), `DELETE FROM auth_login_attempts WHERE email_hash=$1`, emailHash); err != nil {
			return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
		}
		newHash, err := hashPassword(pin)
		if err != nil {
			return c.Status(500).JSON(errJSON("ERR_WALLET_PIN_SAVE_FAILED"))
		}
		if _, err = db.Exec(c.UserContext(), `UPDATE users SET wallet_pin_hash=$2,wallet_pin_set_at=now(),wallet_pin_failed_attempts=0,wallet_pin_locked_until=NULL,updated_at=now() WHERE id=$1`, me.UserID, newHash); err != nil {
			return c.Status(500).JSON(errJSON("ERR_WALLET_PIN_SAVE_FAILED"))
		}
		state, _ := walletSecurityState(c.UserContext(), me.UserID)
		return c.JSON(state)
	})

	// Toggle the wallet lock. Locking is immediately effective; unlocking must
	// be confirmed with the withdrawal PIN.
	secure.Post("/wallet/lock", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		var req struct {
			Locked bool   `json:"locked"`
			Pin    string `json:"pin"`
		}
		if err := c.BodyParser(&req); err != nil {
			return c.Status(400).JSON(errJSON("ERR_INVALID_REQUEST"))
		}
		if req.Locked {
			var pinSet bool
			if err := db.QueryRow(c.UserContext(), `SELECT wallet_pin_hash IS NOT NULL FROM users WHERE id=$1`, me.UserID).Scan(&pinSet); err != nil {
				return c.Status(404).JSON(errJSON("ERR_USER_NOT_FOUND"))
			}
			if !pinSet {
				return c.Status(409).JSON(fiber.Map{"error": "ERR_WALLET_PIN_NOT_SET", "message": "Set a withdrawal PIN before locking your wallet.", "pin_set": false})
			}
			if _, err := db.Exec(c.UserContext(), `UPDATE users SET is_wallet_locked=true,wallet_locked_at=COALESCE(wallet_locked_at,now()),updated_at=now() WHERE id=$1`, me.UserID); err != nil {
				return c.Status(500).JSON(errJSON("ERR_WALLET_LOCK_FAILED"))
			}
		} else {
			check, err := verifyWalletPIN(c.UserContext(), db, me.UserID, strings.TrimSpace(req.Pin), false)
			if err != nil {
				return c.Status(503).JSON(errJSON("ERR_WALLET_UNAVAILABLE"))
			}
			if check.State != walletPINOK {
				return walletPINError(c, check)
			}
			if _, err := db.Exec(c.UserContext(), `UPDATE users SET is_wallet_locked=false,wallet_locked_at=NULL,updated_at=now() WHERE id=$1`, me.UserID); err != nil {
				return c.Status(500).JSON(errJSON("ERR_WALLET_LOCK_FAILED"))
			}
		}
		state, _ := walletSecurityState(c.UserContext(), me.UserID)
		return c.JSON(state)
	})

	secure.Patch("/wallet/security", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		var req struct {
			EmailAlerts *bool `json:"email_alerts"`
		}
		if err := c.BodyParser(&req); err != nil || req.EmailAlerts == nil {
			return c.Status(400).JSON(errJSON("ERR_INVALID_REQUEST"))
		}
		if _, err := db.Exec(c.UserContext(), `UPDATE users SET email_alerts=$2,updated_at=now() WHERE id=$1`, me.UserID, *req.EmailAlerts); err != nil {
			return c.Status(500).JSON(errJSON("ERR_PREFERENCES_UPDATE_FAILED"))
		}
		state, _ := walletSecurityState(c.UserContext(), me.UserID)
		return c.JSON(state)
	})

	secure.Post("/wallet/withdraw", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		var req struct {
			AmountNaira   int64  `json:"amount_ngn"`
			BankAccountID string `json:"bank_account_id"`
			Pin           string `json:"pin"`
		}
		if err := c.BodyParser(&req); err != nil || !validWithdrawalAmount(req.AmountNaira) || strings.TrimSpace(req.BankAccountID) == "" {
			return c.Status(422).JSON(errJSON("ERR_WITHDRAWAL_AMOUNT_INVALID"))
		}
		clientKey := strings.TrimSpace(c.Get("X-Idempotency-Key"))
		if clientKey == "" {
			clientKey = strings.TrimSpace(c.Get("Idempotency-Key"))
		}
		if len(clientKey) < 12 || len(clientKey) > 120 {
			return c.Status(400).JSON(errJSON("ERR_IDEMPOTENCY_KEY_REQUIRED"))
		}
		pin := strings.TrimSpace(req.Pin)
		if pin == "" {
			return c.Status(422).JSON(fiber.Map{"error": "ERR_WALLET_PIN_REQUIRED", "message": "Enter your withdrawal PIN to continue."})
		}
		pinCheck, err := verifyWalletPIN(c.UserContext(), db, me.UserID, pin, true)
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_WALLET_UNAVAILABLE"))
		}
		if pinCheck.State != walletPINOK {
			return walletPINError(c, pinCheck)
		}
		if !requirePaystack() {
			return c.Status(503).JSON(errJSON("ERR_PAYMENT_SERVICE_NOT_CONFIGURED"))
		}
		var email string
		if err := db.QueryRow(c.UserContext(), `SELECT email FROM users WHERE id=$1 AND email_verified=true`, me.UserID).Scan(&email); err != nil {
			return c.Status(403).JSON(errJSON("ERR_EMAIL_VERIFICATION_REQUIRED"))
		}

		key := withdrawalIdempotencyKey(me.UserID, clientKey)
		tx, err := db.Begin(c.UserContext())
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		defer tx.Rollback(c.UserContext())

		// Idempotent replay returns the original request without debiting again.
		var existingID, existingStatus string
		var existingAmount, existingFee, existingNet int64
		if err = tx.QueryRow(c.UserContext(), `SELECT id,status,amount_ngn,fee_ngn,net_amount_ngn FROM withdrawal_requests WHERE idempotency_key=$1`, key).Scan(&existingID, &existingStatus, &existingAmount, &existingFee, &existingNet); err == nil {
			var balance int64
			_ = tx.QueryRow(c.UserContext(), `SELECT balance_ngn FROM wallet_accounts WHERE user_id=$1`, me.UserID).Scan(&balance)
			return c.JSON(fiber.Map{"id": existingID, "status": existingStatus, "amount_ngn": existingAmount, "fee_ngn": existingFee, "net_amount_ngn": existingNet, "debit_amount_ngn": existingAmount + existingFee, "wallet_balance_ngn": balance, "replayed": true})
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return c.Status(500).JSON(errJSON("ERR_DATABASE_QUERY"))
		}

		var bankStatus, last4, bankName string
		if err = tx.QueryRow(c.UserContext(), `SELECT status,account_number_last4,bank_name FROM bank_accounts WHERE id=$1 AND user_id=$2 FOR UPDATE`, req.BankAccountID, me.UserID).Scan(&bankStatus, &last4, &bankName); err != nil {
			return c.Status(404).JSON(errJSON("ERR_BANK_ACCOUNT_NOT_FOUND"))
		}
		if bankStatus != "VERIFIED" {
			return c.Status(422).JSON(errJSON("ERR_BANK_ACCOUNT_NOT_VERIFIED"))
		}

		var balance int64
		if err = tx.QueryRow(c.UserContext(), `SELECT balance_ngn FROM wallet_accounts WHERE user_id=$1 FOR UPDATE`, me.UserID).Scan(&balance); err != nil {
			return c.Status(404).JSON(errJSON("ERR_WALLET_NOT_FOUND"))
		}
		total := req.AmountNaira + withdrawalFeeNaira
		if balance < total {
			return c.Status(402).JSON(fiber.Map{"error": "ERR_WALLET_BALANCE_INSUFFICIENT", "required_ngn": total, "balance_ngn": balance})
		}

		withdrawalID := uuid.NewString()
		reference := withdrawalReference(withdrawalID)
		intentKey := "wallet-withdraw:" + key
		var intentID string
		err = tx.QueryRow(c.UserContext(), `
			INSERT INTO payment_intents(user_id,intent_type,payment_method,idempotency_key,provider_reference,amount_kobo,status,purpose_id,metadata)
			VALUES($1,'WALLET_WITHDRAWAL','PAYSTACK',$2,$3,$4,'CREATED',$5,$6::jsonb)
			RETURNING id`, me.UserID, intentKey, reference, total*100, withdrawalID,
			fmt.Sprintf(`{"amount_ngn":%d,"fee_ngn":%d,"payout_amount_ngn":%d,"bank_last4":"%s"}`, req.AmountNaira, withdrawalFeeNaira, req.AmountNaira, last4)).Scan(&intentID)
		if err != nil {
			return c.Status(500).JSON(errJSON("ERR_WITHDRAWAL_CREATE_FAILED"))
		}

		ledgerID, err := insertLedger(c.UserContext(), tx, me.UserID, "withdrawal:"+withdrawalID, -total, "WITHDRAWAL")
		if err != nil {
			return c.Status(500).JSON(errJSON("ERR_WITHDRAWAL_LEDGER_FAILED"))
		}
		if _, err = tx.Exec(c.UserContext(), `UPDATE ledger_entries SET platform_fee_ngn=$2,payout_amount_ngn=$3 WHERE id=$1`, ledgerID, withdrawalFeeNaira, req.AmountNaira); err != nil {
			return c.Status(500).JSON(errJSON("ERR_WITHDRAWAL_LEDGER_FAILED"))
		}
		_, err = tx.Exec(c.UserContext(), `
			INSERT INTO withdrawal_requests(id,user_id,payment_intent_id,bank_account_id,amount_ngn,fee_ngn,net_amount_ngn,status,idempotency_key,provider_reference,ledger_entry_id)
			VALUES($1,$2,$3,$4,$5,$6,$7,'PENDING_REVIEW',$8,$9,$10)`,
			withdrawalID, me.UserID, intentID, req.BankAccountID, req.AmountNaira, withdrawalFeeNaira, req.AmountNaira, key, reference, ledgerID)
		if err != nil {
			return c.Status(500).JSON(errJSON("ERR_WITHDRAWAL_CREATE_FAILED"))
		}

		if receiptSigningConfigured() {
			claims := map[string]any{
				"receipt_id":        uuid.NewString(),
				"user_id":           me.UserID,
				"type":              "WITHDRAWAL",
				"reference":         reference,
				"amount_ngn":        total,
				"platform_fee_ngn":  withdrawalFeeNaira,
				"payout_amount_ngn": req.AmountNaira,
				"bank_last4":        last4,
				"status":            "PENDING_REVIEW",
				"created_at":        time.Now().UTC().Format(time.RFC3339),
			}
			if err = storeSignedReceipt(c.UserContext(), tx, me.UserID, "WITHDRAWAL", ledgerID, claims); err != nil {
				return c.Status(500).JSON(errJSON("ERR_RECEIPT_SIGNING_FAILED"))
			}
		}

		if _, err = tx.Exec(c.UserContext(), `UPDATE wallet_accounts SET balance_ngn=balance_ngn-$1 WHERE user_id=$2`, total, me.UserID); err != nil {
			return c.Status(500).JSON(errJSON("ERR_WALLET_DEBIT_FAILED"))
		}
		_, _ = tx.Exec(c.UserContext(), `INSERT INTO withdrawal_audit_log(withdrawal_id,actor_id,action,note) VALUES($1,$2,'REQUESTED',$3)`, withdrawalID, me.UserID, fmt.Sprintf("Withdrawal to %s ••••%s", bankName, last4))
		_, _ = tx.Exec(c.UserContext(), `INSERT INTO app_notifications(user_id,category,title,body,action_url,payload) VALUES($1,'WALLET','Withdrawal submitted',$2,'/withdrawals',$3::jsonb)`, me.UserID,
			fmt.Sprintf("Your ₦%s withdrawal is awaiting review.", formatNaira(req.AmountNaira)), fmt.Sprintf(`{"reference":"%s"}`, reference))
		if err = tx.Commit(c.UserContext()); err != nil {
			return c.Status(500).JSON(errJSON("ERR_WITHDRAWAL_COMMIT_FAILED"))
		}

		return c.Status(201).JSON(fiber.Map{
			"id": withdrawalID, "payment_intent_id": intentID, "reference": reference,
			"status": "PENDING_REVIEW", "amount_ngn": req.AmountNaira,
			"fee_ngn": withdrawalFeeNaira, "net_amount_ngn": req.AmountNaira,
			"debit_amount_ngn": total, "wallet_balance_ngn": balance - total,
		})
	})

	secure.Get("/wallet/withdrawals", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		rows, err := db.Query(c.UserContext(), `
			SELECT w.id,w.amount_ngn,w.fee_ngn,w.net_amount_ngn,w.status,w.provider_reference,w.transfer_code,w.failure_reason,w.created_at,w.settled_at,
			       b.bank_name,b.account_number_last4,b.account_name,s.id,s.signed_payload
			FROM withdrawal_requests w JOIN bank_accounts b ON b.id=w.bank_account_id
			LEFT JOIN signed_receipts s ON s.ledger_entry_id=w.ledger_entry_id
			WHERE w.user_id=$1 ORDER BY w.created_at DESC LIMIT 100`, me.UserID)
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		defer rows.Close()
		return c.JSON(fiber.Map{"withdrawals": scanWithdrawals(rows, false)})
	})

	secure.Get("/wallet/withdrawals/:id", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		return c.JSON(fiber.Map{"withdrawal": scanWithdrawalRow(db.QueryRow(c.UserContext(), `
			SELECT w.id,w.amount_ngn,w.fee_ngn,w.net_amount_ngn,w.status,w.provider_reference,w.transfer_code,w.failure_reason,w.created_at,w.settled_at,
			       b.bank_name,b.account_number_last4,b.account_name,s.id,s.signed_payload
			FROM withdrawal_requests w JOIN bank_accounts b ON b.id=w.bank_account_id
			LEFT JOIN signed_receipts s ON s.ledger_entry_id=w.ledger_entry_id
			WHERE w.id=$1 AND w.user_id=$2`, c.Params("id"), me.UserID), false)})
	})

	secure.Get("/admin/withdrawals", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		if me.Role != "ADMIN" {
			return c.Status(403).JSON(errJSON("ERR_ROLE_FORBIDDEN"))
		}
		status := strings.TrimSpace(c.Query("status"))
		rows, err := db.Query(c.UserContext(), `
			SELECT w.id,w.amount_ngn,w.fee_ngn,w.net_amount_ngn,w.status,w.provider_reference,w.transfer_code,w.failure_reason,w.created_at,w.settled_at,
			       b.bank_name,b.account_number_last4,b.account_name,s.id,s.signed_payload,
			       u.email,u.display_name
			FROM withdrawal_requests w JOIN bank_accounts b ON b.id=w.bank_account_id
			LEFT JOIN signed_receipts s ON s.ledger_entry_id=w.ledger_entry_id
			JOIN users u ON u.id=w.user_id
			WHERE ($1='' OR w.status=$1) ORDER BY
			  CASE w.status WHEN 'PENDING_REVIEW' THEN 0 WHEN 'APPROVED' THEN 1 WHEN 'PROCESSING' THEN 2 ELSE 3 END,
			  w.created_at ASC LIMIT 200`, status)
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		defer rows.Close()
		items := scanAdminWithdrawals(rows)
		return c.JSON(fiber.Map{"withdrawals": items})
	})

	secure.Post("/admin/withdrawals/:id/review", func(c *fiber.Ctx) error {
		me := c.Locals("identity").(identity)
		if me.Role != "ADMIN" {
			return c.Status(403).JSON(errJSON("ERR_ROLE_FORBIDDEN"))
		}
		var req struct {
			Decision string `json:"decision"`
			Reason   string `json:"reason"`
		}
		if err := c.BodyParser(&req); err != nil {
			return c.Status(400).JSON(errJSON("ERR_WITHDRAWAL_DECISION_INVALID"))
		}
		decision := strings.ToUpper(strings.TrimSpace(req.Decision))
		reason := strings.TrimSpace(req.Reason)
		if decision != "APPROVED" && decision != "REJECTED" {
			return c.Status(422).JSON(errJSON("ERR_WITHDRAWAL_DECISION_INVALID"))
		}
		if decision == "REJECTED" && len(reason) < 5 {
			return c.Status(422).JSON(errJSON("ERR_WITHDRAWAL_REASON_REQUIRED"))
		}

		tx, err := db.Begin(c.UserContext())
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		defer tx.Rollback(c.UserContext())
		var userID, intentID, status string
		var amount, fee, total int64
		err = tx.QueryRow(c.UserContext(), `SELECT user_id,payment_intent_id,status,amount_ngn,fee_ngn FROM withdrawal_requests WHERE id=$1 FOR UPDATE`, c.Params("id")).Scan(&userID, &intentID, &status, &amount, &fee)
		if err != nil {
			return c.Status(404).JSON(errJSON("ERR_WITHDRAWAL_NOT_FOUND"))
		}
		if status != "PENDING_REVIEW" {
			return c.Status(409).JSON(errJSON("ERR_WITHDRAWAL_NOT_PENDING"))
		}
		total = amount + fee
		var reversalLedgerID string

		if decision == "REJECTED" {
			_, err = tx.Exec(c.UserContext(), `UPDATE withdrawal_requests SET status='REJECTED',reviewed_by=$1,reviewed_at=now(),review_note=$2,updated_at=now() WHERE id=$3`, me.UserID, reason, c.Params("id"))
			if err == nil {
				_, err = tx.Exec(c.UserContext(), `UPDATE payment_intents SET status='CANCELLED',updated_at=now() WHERE id=$1`, intentID)
			}
			if err == nil {
				_, err = tx.Exec(c.UserContext(), `UPDATE wallet_accounts SET balance_ngn=balance_ngn+$1 WHERE user_id=$2`, total, userID)
			}
			if err == nil {
				reversalLedgerID, err = insertLedger(c.UserContext(), tx, userID, "withdrawal-reversal:"+c.Params("id"), total, "WITHDRAWAL_REVERSAL")
			}
			if err == nil && receiptSigningConfigured() {
				claims := map[string]any{"receipt_id": uuid.NewString(), "user_id": userID, "type": "WITHDRAWAL_REVERSAL", "reference": c.Params("id"), "amount_ngn": total, "status": "REJECTED", "created_at": time.Now().UTC().Format(time.RFC3339)}
				err = storeSignedReceipt(c.UserContext(), tx, userID, "WITHDRAWAL_REVERSAL", reversalLedgerID, claims)
			}
			if err == nil {
				_, err = tx.Exec(c.UserContext(), `INSERT INTO withdrawal_audit_log(withdrawal_id,actor_id,action,note) VALUES($1,$2,'REJECTED',$3)`, c.Params("id"), me.UserID, reason)
			}
			if err == nil {
				_, err = tx.Exec(c.UserContext(), `INSERT INTO app_notifications(user_id,category,title,body,action_url,payload) VALUES($1,'WALLET','Withdrawal returned',$2,'/withdrawals',$3::jsonb)`, userID, "Your withdrawal was not approved. The funds are back in your wallet.", `{}`)
			}
		} else {
			_, err = tx.Exec(c.UserContext(), `UPDATE withdrawal_requests SET status='APPROVED',reviewed_by=$1,reviewed_at=now(),review_note=NULLIF($2,''),updated_at=now() WHERE id=$3`, me.UserID, reason, c.Params("id"))
			if err == nil {
				_, err = tx.Exec(c.UserContext(), `INSERT INTO withdrawal_audit_log(withdrawal_id,actor_id,action,note) VALUES($1,$2,'APPROVED',$3)`, c.Params("id"), me.UserID, reason)
			}
		}
		if err != nil {
			return c.Status(500).JSON(errJSON("ERR_WITHDRAWAL_REVIEW_FAILED"))
		}
		if err = tx.Commit(c.UserContext()); err != nil {
			return c.Status(500).JSON(errJSON("ERR_WITHDRAWAL_REVIEW_COMMIT_FAILED"))
		}
		if decision == "REJECTED" {
			go sendPushNotificationToUser(db, userID, "Withdrawal returned", "Your withdrawal was not approved. The funds are back in your wallet.", "/withdrawals")
		}
		return c.JSON(fiber.Map{"id": c.Params("id"), "status": decision, "reviewed_by": me.UserID})
	})
}

type withdrawalScanner interface {
	Scan(dest ...any) error
}

type withdrawalRow struct {
	ID, Status, Reference, TransferCode, FailureReason, BankName, Last4, AccountName string
	Amount, Fee, Net                                                                 int64
	CreatedAt                                                                        time.Time
	SettledAt                                                                        *time.Time
	ReceiptID, SignedPayload                                                         *string
}

func scanWithdrawalRow(row withdrawalScanner, admin bool) withdrawalRow {
	var item withdrawalRow
	var transferCode, failureReason, receiptID, signedPayload *string
	var settledAt *time.Time
	err := row.Scan(&item.ID, &item.Amount, &item.Fee, &item.Net, &item.Status, &item.Reference, &transferCode, &failureReason, &item.CreatedAt, &settledAt, &item.BankName, &item.Last4, &item.AccountName, &receiptID, &signedPayload)
	if err != nil {
		return withdrawalRow{}
	}
	item.TransferCode = derefString(transferCode)
	item.FailureReason = derefString(failureReason)
	item.ReceiptID = receiptID
	item.SignedPayload = signedPayload
	item.SettledAt = settledAt
	_ = admin
	return item
}

func scanWithdrawals(rows pgx.Rows, admin bool) []fiber.Map {
	items := make([]fiber.Map, 0)
	for rows.Next() {
		item := scanWithdrawalRow(rows, admin)
		if item.ID == "" {
			continue
		}
		items = append(items, fiber.Map{
			"id": item.ID, "amount_ngn": item.Amount, "fee_ngn": item.Fee, "net_amount_ngn": item.Net,
			"debit_amount_ngn": item.Amount + item.Fee,
			"status":           item.Status, "reference": item.Reference, "transfer_code": item.TransferCode,
			"failure_reason": item.FailureReason, "created_at": item.CreatedAt, "settled_at": item.SettledAt,
			"bank_name": item.BankName, "last4": item.Last4, "account_name": item.AccountName,
			"receipt_id": item.ReceiptID, "signed_receipt": item.SignedPayload,
		})
	}
	return items
}

func scanAdminWithdrawals(rows pgx.Rows) []fiber.Map {
	items := make([]fiber.Map, 0)
	for rows.Next() {
		var id, status, reference, bankName, last4, accountName, email, displayName string
		var amount, fee, net int64
		var transferCode, failureReason, receiptID, signedPayload *string
		var createdAt time.Time
		var settledAt *time.Time
		err := rows.Scan(&id, &amount, &fee, &net, &status, &reference, &transferCode, &failureReason, &createdAt, &settledAt,
			&bankName, &last4, &accountName, &receiptID, &signedPayload, &email, &displayName)
		if err != nil {
			continue
		}
		items = append(items, fiber.Map{
			"id": id, "amount_ngn": amount, "fee_ngn": fee, "net_amount_ngn": net,
			"debit_amount_ngn": amount + fee,
			"status":           status, "reference": reference, "transfer_code": derefString(transferCode),
			"failure_reason": derefString(failureReason), "created_at": createdAt, "settled_at": settledAt,
			"bank_name": bankName, "last4": last4, "account_name": accountName,
			"receipt_id": receiptID, "signed_receipt": signedPayload,
			"email": email, "display_name": displayName,
		})
	}
	return items
}

func derefString(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func formatNaira(amount int64) string {
	return fmt.Sprintf("%d", amount)
}

func withdrawalWebhookReason(ctx context.Context, db *pgxpool.Pool, eventID, fallback string) string {
	var raw []byte
	if err := db.QueryRow(ctx, `SELECT payload::text FROM paystack_webhook_events WHERE event_id=$1`, eventID).Scan(&raw); err != nil {
		return fallback
	}
	var event struct {
		Data struct {
			Reason  string `json:"reason"`
			Message string `json:"message"`
		} `json:"data"`
	}
	if err := json.Unmarshal(raw, &event); err == nil {
		if reason := strings.TrimSpace(event.Data.Reason); reason != "" {
			return reason
		}
		if message := strings.TrimSpace(event.Data.Message); message != "" {
			return message
		}
	}
	return fallback
}

func processApprovedWithdrawals(db *pgxpool.Pool) {
	if !requirePaystack() {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	rows, err := db.Query(ctx, `SELECT id FROM withdrawal_requests WHERE status IN ('APPROVED','PROCESSING') AND attempts<5 AND (next_attempt_at IS NULL OR next_attempt_at<=now()) ORDER BY created_at LIMIT 10`)
	if err != nil {
		return
	}
	ids := make([]string, 0)
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()
	for _, id := range ids {
		processWithdrawalAttempt(ctx, db, id)
	}
}

func processWithdrawalAttempt(ctx context.Context, db *pgxpool.Pool, id string) {
	tx, err := db.Begin(ctx)
	if err != nil {
		return
	}
	defer tx.Rollback(ctx)
	var status, reference, recipientCode string
	var amount, attempts int64
	err = tx.QueryRow(ctx, `SELECT w.status,w.provider_reference,w.net_amount_ngn,w.attempts,b.recipient_code FROM withdrawal_requests w JOIN bank_accounts b ON b.id=w.bank_account_id WHERE w.id=$1 FOR UPDATE OF w`, id).Scan(&status, &reference, &amount, &attempts, &recipientCode)
	if err != nil {
		return
	}
	if status != "APPROVED" && status != "PROCESSING" {
		_ = tx.Commit(ctx)
		return
	}

	if status == "APPROVED" {
		_, err = tx.Exec(ctx, `UPDATE withdrawal_requests SET status='PROCESSING',attempts=attempts+1,next_attempt_at=now()+interval '2 minutes',updated_at=now() WHERE id=$1`, id)
		if err != nil || tx.Commit(ctx) != nil {
			return
		}
		metadata := map[string]any{"withdrawal_id": id, "platform": "DE RIDE"}
		transferCode, providerStatus, err := initiateWithdrawalTransfer(ctx, reference, amount, recipientCode, metadata)
		if err != nil {
			_, _ = db.Exec(ctx, `UPDATE withdrawal_requests SET failure_reason=$1,updated_at=now() WHERE id=$2 AND status='PROCESSING'`, "Awaiting provider confirmation", id)
			return
		}
		_, _ = db.Exec(ctx, `UPDATE withdrawal_requests SET transfer_code=NULLIF($1,''),updated_at=now() WHERE id=$2`, transferCode, id)
		_, _ = db.Exec(ctx, `UPDATE payment_intents SET status='PENDING',updated_at=now() WHERE provider_reference=$1 AND intent_type='WALLET_WITHDRAWAL'`, reference)
		_, _ = db.Exec(ctx, `INSERT INTO withdrawal_audit_log(withdrawal_id,action,note) VALUES($1,'SUBMITTED',$2)`, id, "Paystack transfer submitted")
		switch providerStatus {
		case "SUCCESS":
			_ = settleWithdrawalSuccess(ctx, db, reference, transferCode)
		case "FAILED", "REVERSED":
			_ = settleWithdrawalFailure(ctx, db, reference, "Paystack rejected the transfer", providerStatus == "REVERSED")
		}
		return
	}

	_ = tx.Commit(ctx)
	providerStatus, err := verifyPaystackTransfer(ctx, reference)
	if err != nil {
		_, _ = db.Exec(ctx, `UPDATE withdrawal_requests SET next_attempt_at=now()+interval '5 minutes',updated_at=now() WHERE id=$1 AND status='PROCESSING'`, id)
		return
	}
	switch providerStatus {
	case "SUCCESS":
		_ = settleWithdrawalSuccess(ctx, db, reference, "")
	case "FAILED", "REVERSED":
		_ = settleWithdrawalFailure(ctx, db, reference, "Paystack reported an unsuccessful transfer", providerStatus == "REVERSED")
	default:
		_, _ = db.Exec(ctx, `UPDATE withdrawal_requests SET next_attempt_at=now()+interval '5 minutes',updated_at=now() WHERE id=$1 AND status='PROCESSING'`, id)
	}
}

func settleWithdrawalSuccess(ctx context.Context, db *pgxpool.Pool, reference, transferCode string) error {
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var id, userID, intentID, status string
	if err = tx.QueryRow(ctx, `SELECT id,user_id,payment_intent_id,status FROM withdrawal_requests WHERE provider_reference=$1 FOR UPDATE`, reference).Scan(&id, &userID, &intentID, &status); err != nil {
		return err
	}
	if status == "SUCCEEDED" || status == "FAILED" || status == "REJECTED" || status == "REVERSED" {
		return tx.Commit(ctx)
	}
	_, err = tx.Exec(ctx, `UPDATE withdrawal_requests SET status='SUCCEEDED',settled_at=now(),transfer_code=COALESCE(NULLIF($2,''),transfer_code),failure_reason=NULL,updated_at=now(),next_attempt_at=NULL WHERE id=$1`, id, transferCode)
	if err == nil {
		_, err = tx.Exec(ctx, `UPDATE payment_intents SET status='SUCCEEDED',settled_at=now(),updated_at=now() WHERE id=$1`, intentID)
	}
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO withdrawal_audit_log(withdrawal_id,action,note) VALUES($1,'SUCCEEDED',$2)`, id, "Bank transfer completed")
	}
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO app_notifications(user_id,category,title,body,action_url,payload) VALUES($1,'WALLET','Withdrawal completed',$2,'/withdrawals',$3::jsonb)`, userID, "Your withdrawal has been sent to your bank account.", fmt.Sprintf(`{"reference":"%s"}`, reference))
	}
	if err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	go sendPushNotificationToUser(db, userID, "Withdrawal completed", "Your withdrawal has been sent to your bank account.", "/withdrawals")
	return nil
}

func settleWithdrawalFailure(ctx context.Context, db *pgxpool.Pool, reference, reason string, reversed bool) error {
	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var id, userID, intentID, status string
	var amount, fee int64
	var hasReversal bool
	err = tx.QueryRow(ctx, `SELECT id,user_id,payment_intent_id,status,amount_ngn,fee_ngn,reversal_ledger_entry_id IS NOT NULL FROM withdrawal_requests WHERE provider_reference=$1 FOR UPDATE`, reference).Scan(&id, &userID, &intentID, &status, &amount, &fee, &hasReversal)
	if err != nil {
		return err
	}
	if hasReversal || status == "FAILED" || status == "REJECTED" || status == "REVERSED" {
		return tx.Commit(ctx)
	}
	if status == "SUCCEEDED" && !reversed {
		return tx.Commit(ctx)
	}

	nextStatus, action, intentStatus := "FAILED", "FAILED", "FAILED"
	if reversed {
		nextStatus, action, intentStatus = "REVERSED", "REVERSED", "REFUNDED"
	}
	total := amount + fee
	_, err = tx.Exec(ctx, `UPDATE withdrawal_requests SET status=$1,failure_reason=$2,settled_at=now(),updated_at=now(),next_attempt_at=NULL WHERE id=$3`, nextStatus, reason, id)
	if err == nil {
		_, err = tx.Exec(ctx, `UPDATE payment_intents SET status=$1,updated_at=now() WHERE id=$2`, intentStatus, intentID)
	}
	if err == nil {
		_, err = tx.Exec(ctx, `UPDATE wallet_accounts SET balance_ngn=balance_ngn+$1 WHERE user_id=$2`, total, userID)
	}
	var reversalID string
	if err == nil {
		reversalID, err = insertLedger(ctx, tx, userID, "withdrawal-reversal:"+id, total, "WITHDRAWAL_REVERSAL")
	}
	if err == nil {
		_, err = tx.Exec(ctx, `UPDATE withdrawal_requests SET reversal_ledger_entry_id=$1 WHERE id=$2`, reversalID, id)
	}
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO withdrawal_audit_log(withdrawal_id,action,note) VALUES($1,$2,$3)`, id, action, reason)
	}
	if err == nil {
		_, err = tx.Exec(ctx, `INSERT INTO app_notifications(user_id,category,title,body,action_url,payload) VALUES($1,'WALLET','Withdrawal returned',$2,'/withdrawals',$3::jsonb)`, userID, "Your bank transfer was not completed. The funds are back in your wallet.", fmt.Sprintf(`{"reference":"%s"}`, reference))
	}
	if err != nil {
		return err
	}
	if err = tx.Commit(ctx); err != nil {
		return err
	}
	go sendPushNotificationToUser(db, userID, "Withdrawal returned", "Your bank transfer was not completed. The funds are back in your wallet.", "/withdrawals")
	return nil
}
