package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"encoding/base64"
	"errors"
	"fmt"
	"html"
	"io"
	"log"
	"math/big"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"net/textproto"
	"os"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/argon2"
)

var allowedRegistrationRoles = map[string]bool{"PASSENGER": true, "DRIVER": true, "DISPATCHER": true, "BIKER": true, "DISPATCH_RIDER": true, "PARK_OPERATOR": true}

func registerAuthRoutes(v1 fiber.Router, db *pgxpool.Pool) {
	v1.Post("/auth/register", func(c *fiber.Ctx) error {
		var body struct {
			Name            string `json:"name"`
			Email           string `json:"email"`
			PhoneNumber     string `json:"phone_number"`
			Password        string `json:"password"`
			Role            string `json:"role"`
			LanguagePref    string `json:"language_pref"`
			GPSOptIn        bool   `json:"gps_opt_in"`
			TermsAccepted   bool   `json:"terms_accepted"`
			PrivacyAccepted bool   `json:"privacy_accepted"`
		}
		if err := c.BodyParser(&body); err != nil {
			return c.Status(400).JSON(errJSON("ERR_INVALID_REQUEST"))
		}
		body.Email = strings.ToLower(strings.TrimSpace(body.Email))
		body.PhoneNumber = normalizeNigerianPhone(body.PhoneNumber)
		body.Role = strings.ToUpper(strings.TrimSpace(body.Role))
		body.LanguagePref = strings.ToUpper(strings.TrimSpace(body.LanguagePref))
		if body.Role == "" {
			body.Role = "PASSENGER"
		}
		if body.LanguagePref == "" {
			body.LanguagePref = "EN"
		}
		if _, err := mail.ParseAddress(body.Email); err != nil || body.PhoneNumber == "" || len(body.Password) < 10 || len(body.Password) > 128 || !allowedRegistrationRoles[body.Role] || len(body.Name) > 120 || !map[string]bool{"EN": true, "YO": true, "HA": true, "IG": true, "PCM": true}[body.LanguagePref] || !body.TermsAccepted || !body.PrivacyAccepted {
			return c.Status(400).JSON(errJSON("ERR_INVALID_REGISTRATION"))
		}
		if len(os.Getenv("JWT_ACCESS_SECRET")) < 32 || len(os.Getenv("JWT_REFRESH_SECRET")) < 32 {
			return c.Status(503).JSON(errJSON("ERR_AUTH_NOT_CONFIGURED"))
		}
		registrationHash := authEmailHash(body.Email, os.Getenv("JWT_ACCESS_SECRET"))
		var registrationAttempts int
		var registrationWindow time.Time
		if err := db.QueryRow(c.UserContext(), `INSERT INTO auth_registration_attempts(email_hash,window_started_at,attempt_count) VALUES($1,now(),1) ON CONFLICT(email_hash) DO UPDATE SET window_started_at=CASE WHEN auth_registration_attempts.window_started_at<=now()-interval '1 hour' THEN now() ELSE auth_registration_attempts.window_started_at END,attempt_count=CASE WHEN auth_registration_attempts.window_started_at<=now()-interval '1 hour' THEN 1 ELSE auth_registration_attempts.attempt_count+1 END RETURNING attempt_count,window_started_at`, registrationHash).Scan(&registrationAttempts, &registrationWindow); err != nil {
			return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
		}
		if registrationAttempts > 3 {
			return c.Status(429).JSON(fiber.Map{"error": "ERR_OTP_REQUEST_RATE_LIMITED", "message": "too many verification requests; try again later", "retry_after_seconds": retryAfterSeconds(registrationWindow, time.Hour)})
		}
		digest, err := hashPassword(body.Password)
		if err != nil {
			return c.Status(500).JSON(errJSON("ERR_PASSWORD_HASH"))
		}
		code, err := otpCode()
		if err != nil {
			return c.Status(500).JSON(errJSON("ERR_OTP_CREATE"))
		}
		tx, err := db.Begin(c.UserContext())
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		defer tx.Rollback(c.UserContext())
		requestedRole := body.Role
		activeRole := body.Role
		if requestedRole == "DRIVER" || requestedRole == "DISPATCHER" || requestedRole == "PARK_OPERATOR" || requestedRole == "BIKER" || requestedRole == "DISPATCH_RIDER" {
			activeRole = "PASSENGER"
		}
		var userID string
		err = tx.QueryRow(c.UserContext(), `INSERT INTO users(email,password_hash,active_role,roles,display_name,phone_number,language_pref,gps_opt_in,terms_accepted_at,privacy_accepted_at) VALUES($1,$2,$3,ARRAY[$3]::text[],$4,$5,$6,$7,now(),now()) RETURNING id`, body.Email, digest, activeRole, strings.TrimSpace(body.Name), body.PhoneNumber, body.LanguagePref, body.GPSOptIn).Scan(&userID)
		if err != nil {
			if !isEmailUniqueViolation(err) {
				if isUniqueViolation(err) {
					return c.Status(409).JSON(errJSON("ERR_PHONE_ALREADY_REGISTERED"))
				}
				return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
			}
			if rollbackErr := tx.Rollback(c.UserContext()); rollbackErr != nil && !errors.Is(rollbackErr, pgx.ErrTxClosed) {
				return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
			}

			var existingUserID string
			var emailVerified bool
			if lookupErr := db.QueryRow(c.UserContext(), `SELECT id,email_verified FROM users WHERE email=$1`, body.Email).Scan(&existingUserID, &emailVerified); lookupErr != nil {
				if errors.Is(lookupErr, pgx.ErrNoRows) {
					return c.Status(409).JSON(errJSON("ERR_EMAIL_ALREADY_REGISTERED"))
				}
				return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
			}
			if emailVerified {
				return c.Status(409).JSON(errJSON("ERR_EMAIL_ALREADY_REGISTERED"))
			}

			pendingCode, expiryMinutes, refreshErr := replacePendingOTP(c.UserContext(), db, existingUserID)
			if refreshErr != nil {
				return c.Status(503).JSON(errJSON("ERR_OTP_CREATE"))
			}
			if deliveryErr := sendOTP(body.Email, pendingCode); deliveryErr != nil {
				releaseFailedOTPRequest(c.UserContext(), db, registrationHash)
				log.Printf("registration verification email delivery failed: %v", deliveryErr)
				return c.Status(503).JSON(errJSON("ERR_EMAIL_DELIVERY_FAILED"))
			}
			return c.Status(202).JSON(fiber.Map{
				"status":             "OTP_SENT",
				"expires_in_seconds": int(expiryMinutes) * 60,
				"existing_account":   true,
			})
		}
		if requestedRole != activeRole {
			if _, err = tx.Exec(c.UserContext(), `INSERT INTO role_requests(user_id,requested_role) VALUES($1,$2)`, userID, requestedRole); err != nil {
				return c.Status(500).JSON(errJSON("ERR_ROLE_REQUEST_CREATE_FAILED"))
			}
			if _, err = tx.Exec(c.UserContext(), `INSERT INTO role_audit_log(user_id,actor_id,action,role,note) VALUES($1,$1,'REQUESTED',$2,'Initial account role selection')`, userID, requestedRole); err != nil {
				return c.Status(500).JSON(errJSON("ERR_ROLE_AUDIT_FAILED"))
			}
		}
		otpExpiryMinutes := envInt32("OTP_EXPIRY_MINUTES", 10)
		if _, err = tx.Exec(c.UserContext(), `INSERT INTO email_otps(user_id,otp_hash,expires_at) VALUES($1,$2,now()+make_interval(mins=>$3))`, userID, otpHash(code), otpExpiryMinutes); err != nil {
			return c.Status(500).JSON(errJSON("ERR_OTP_CREATE"))
		}
		if _, err = tx.Exec(c.UserContext(), `INSERT INTO wallet_accounts(user_id,balance_ngn) VALUES($1,0) ON CONFLICT(user_id) DO NOTHING`, userID); err != nil {
			return c.Status(500).JSON(errJSON("ERR_WALLET_INITIALIZE"))
		}
		if _, err = tx.Exec(c.UserContext(), `INSERT INTO amebo_wallets(user_id,free_tokens,free_expires_at,purchased_tokens) VALUES($1,10,(date_trunc('day',now() AT TIME ZONE 'Africa/Lagos') + interval '1 day') AT TIME ZONE 'Africa/Lagos',0) ON CONFLICT(user_id) DO NOTHING`, userID); err != nil {
			return c.Status(500).JSON(errJSON("ERR_TOKEN_WALLET_INITIALIZE"))
		}
		if err = tx.Commit(c.UserContext()); err != nil {
			return c.Status(500).JSON(errJSON("ERR_DATABASE_QUERY"))
		}
		if err = sendOTP(body.Email, code); err != nil {
			releaseFailedOTPRequest(c.UserContext(), db, registrationHash)
			log.Printf("registration verification email delivery failed: %v", err)
			return c.Status(503).JSON(errJSON("ERR_EMAIL_DELIVERY_FAILED"))
		}
		return c.Status(202).JSON(fiber.Map{"status": "OTP_SENT", "expires_in_seconds": int(otpExpiryMinutes) * 60})
	})
	v1.Post("/auth/verify-otp", func(c *fiber.Ctx) error {
		var body struct {
			Email string `json:"email"`
			Code  string `json:"code"`
		}
		if err := c.BodyParser(&body); err != nil {
			return c.Status(400).JSON(errJSON("ERR_INVALID_REQUEST"))
		}
		body.Email = strings.ToLower(strings.TrimSpace(body.Email))
		if len(body.Code) != 6 {
			return c.Status(400).JSON(errJSON("ERR_INVALID_OTP"))
		}
		tx, err := db.Begin(c.UserContext())
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		defer tx.Rollback(c.UserContext())
		var userID, stored string
		var attempts int
		err = tx.QueryRow(c.UserContext(), `SELECT u.id,o.otp_hash,o.attempts FROM users u JOIN email_otps o ON o.user_id=u.id WHERE u.email=$1 AND o.consumed_at IS NULL AND o.expires_at>now() ORDER BY o.created_at DESC LIMIT 1 FOR UPDATE OF o`, body.Email).Scan(&userID, &stored, &attempts)
		if err != nil {
			return c.Status(400).JSON(errJSON("ERR_OTP_INVALID_OR_EXPIRED"))
		}
		if attempts >= int(envInt32("OTP_MAX_ATTEMPTS", 5)) {
			return c.Status(429).JSON(errJSON("ERR_OTP_ATTEMPTS_EXCEEDED"))
		}
		if !hmac.Equal([]byte(stored), []byte(otpHash(body.Code))) {
			_, _ = tx.Exec(c.UserContext(), `UPDATE email_otps SET attempts=attempts+1 WHERE user_id=$1 AND consumed_at IS NULL`, userID)
			_ = tx.Commit(c.UserContext())
			return c.Status(400).JSON(errJSON("ERR_OTP_INVALID_OR_EXPIRED"))
		}
		if _, err = tx.Exec(c.UserContext(), `UPDATE email_otps SET consumed_at=now() WHERE user_id=$1 AND consumed_at IS NULL`, userID); err != nil {
			return c.Status(500).JSON(errJSON("ERR_DATABASE_QUERY"))
		}
		if _, err = tx.Exec(c.UserContext(), `UPDATE users SET email_verified=true WHERE id=$1`, userID); err != nil {
			return c.Status(500).JSON(errJSON("ERR_DATABASE_QUERY"))
		}
		if err = tx.Commit(c.UserContext()); err != nil {
			return c.Status(500).JSON(errJSON("ERR_DATABASE_QUERY"))
		}
		return issueToken(c, userID, "", db)
	})
	v1.Post("/auth/verify-otp/resend", func(c *fiber.Ctx) error {
		var body struct {
			Email string `json:"email"`
		}
		if err := c.BodyParser(&body); err != nil {
			return c.Status(400).JSON(errJSON("ERR_INVALID_REQUEST"))
		}
		email := strings.ToLower(strings.TrimSpace(body.Email))
		if _, err := mail.ParseAddress(email); err != nil {
			return c.Status(422).JSON(errJSON("ERR_INVALID_EMAIL"))
		}
		secret := os.Getenv("JWT_ACCESS_SECRET")
		if len(secret) < 32 {
			return c.Status(503).JSON(errJSON("ERR_AUTH_NOT_CONFIGURED"))
		}
		emailHash := authEmailHash(email, secret)
		var attempts int
		var window time.Time
		if err := db.QueryRow(c.UserContext(), `INSERT INTO auth_registration_attempts(email_hash,window_started_at,attempt_count) VALUES($1,now(),1) ON CONFLICT(email_hash) DO UPDATE SET window_started_at=CASE WHEN auth_registration_attempts.window_started_at<=now()-interval '1 hour' THEN now() ELSE auth_registration_attempts.window_started_at END,attempt_count=CASE WHEN auth_registration_attempts.window_started_at<=now()-interval '1 hour' THEN 1 ELSE auth_registration_attempts.attempt_count+1 END RETURNING attempt_count,window_started_at`, emailHash).Scan(&attempts, &window); err != nil {
			return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
		}
		if attempts > 3 {
			return c.Status(429).JSON(fiber.Map{"error": "ERR_OTP_REQUEST_RATE_LIMITED", "message": "too many verification requests; try again later", "retry_after_seconds": retryAfterSeconds(window, time.Hour)})
		}

		var userID string
		var verified bool
		err := db.QueryRow(c.UserContext(), `SELECT id,email_verified FROM users WHERE email=$1`, email).Scan(&userID, &verified)
		// Unknown and already-verified addresses get the same accepted response,
		// so resend cannot be used to discover registered emails.
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && verified) {
			return c.Status(202).JSON(fiber.Map{"status": "OTP_RESENT"})
		}
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
		}
		code, otpExpiryMinutes, err := replacePendingOTP(c.UserContext(), db, userID)
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_OTP_CREATE"))
		}
		if err = sendOTP(email, code); err != nil {
			releaseFailedOTPRequest(c.UserContext(), db, emailHash)
			log.Printf("verification email delivery failed: %v", err)
			return c.Status(503).JSON(errJSON("ERR_EMAIL_DELIVERY_FAILED"))
		}
		return c.Status(202).JSON(fiber.Map{"status": "OTP_RESENT", "expires_in_seconds": int(otpExpiryMinutes) * 60})
	})
	v1.Post("/auth/login", func(c *fiber.Ctx) error {
		var body struct {
			Email    string `json:"email"`
			Password string `json:"password"`
		}
		if err := c.BodyParser(&body); err != nil {
			return c.Status(400).JSON(errJSON("ERR_INVALID_REQUEST"))
		}
		body.Email = strings.ToLower(strings.TrimSpace(body.Email))
		secret := os.Getenv("JWT_ACCESS_SECRET")
		if len(secret) < 32 {
			return c.Status(503).JSON(errJSON("ERR_AUTH_NOT_CONFIGURED"))
		}
		emailHash := authEmailHash(body.Email, secret)
		var attempts int
		var loginWindow time.Time
		if err := db.QueryRow(c.UserContext(), `INSERT INTO auth_login_attempts(email_hash,window_started_at,attempt_count) VALUES($1,now(),1) ON CONFLICT(email_hash) DO UPDATE SET window_started_at=CASE WHEN auth_login_attempts.window_started_at<=now()-interval '15 minutes' THEN now() ELSE auth_login_attempts.window_started_at END,attempt_count=CASE WHEN auth_login_attempts.window_started_at<=now()-interval '15 minutes' THEN 1 ELSE auth_login_attempts.attempt_count+1 END RETURNING attempt_count,window_started_at`, emailHash).Scan(&attempts, &loginWindow); err != nil {
			return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
		}
		if attempts > 10 {
			return c.Status(429).JSON(fiber.Map{"error": "ERR_LOGIN_RATE_LIMITED", "message": "too many sign-in attempts; try again later", "retry_after_seconds": retryAfterSeconds(loginWindow, 15*time.Minute)})
		}
		var id, digest, role string
		var verified bool
		err := db.QueryRow(c.UserContext(), `SELECT id,password_hash,active_role,email_verified FROM users WHERE email=$1`, body.Email).Scan(&id, &digest, &role, &verified)
		if errors.Is(err, pgx.ErrNoRows) {
			burnPasswordCheck(body.Password)
			return c.Status(401).JSON(errJSON("ERR_INVALID_CREDENTIALS"))
		}
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
		}
		if !verifyPassword(body.Password, digest) {
			return c.Status(401).JSON(errJSON("ERR_INVALID_CREDENTIALS"))
		}
		if !verified {
			return c.Status(403).JSON(errJSON("ERR_EMAIL_NOT_VERIFIED"))
		}
		if _, err := db.Exec(c.UserContext(), `DELETE FROM auth_login_attempts WHERE email_hash=$1`, emailHash); err != nil {
			return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
		}
		return issueToken(c, id, role, db)
	})
	v1.Post("/auth/refresh", func(c *fiber.Ctx) error {
		var body struct {
			RefreshToken string `json:"refresh_token"`
		}
		if err := c.BodyParser(&body); err != nil || body.RefreshToken == "" {
			return c.Status(400).JSON(errJSON("ERR_INVALID_REQUEST"))
		}
		secret := os.Getenv("JWT_REFRESH_SECRET")
		if len(secret) < 32 {
			return c.Status(503).JSON(errJSON("ERR_AUTH_NOT_CONFIGURED"))
		}
		parsed, err := jwt.Parse(body.RefreshToken, func(token *jwt.Token) (any, error) {
			if token.Method.Alg() != jwt.SigningMethodHS256.Alg() {
				return nil, jwt.ErrSignatureInvalid
			}
			return []byte(secret), nil
		})
		if err != nil || !parsed.Valid {
			return c.Status(401).JSON(errJSON("ERR_INVALID_REFRESH_TOKEN"))
		}
		claims, ok := parsed.Claims.(jwt.MapClaims)
		if !ok || claims["token_type"] != "refresh" {
			return c.Status(401).JSON(errJSON("ERR_INVALID_REFRESH_TOKEN"))
		}
		userID, _ := claims["sub"].(string)
		jti, _ := claims["jti"].(string)
		if userID == "" || jti == "" {
			return c.Status(401).JSON(errJSON("ERR_INVALID_REFRESH_TOKEN"))
		}
		tx, err := db.Begin(c.UserContext())
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		defer tx.Rollback(c.UserContext())
		var revokedUser string
		if err = tx.QueryRow(c.UserContext(), `UPDATE auth_refresh_tokens SET revoked_at=now() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>now() RETURNING user_id`, jti, userID).Scan(&revokedUser); err != nil {
			return c.Status(401).JSON(errJSON("ERR_REFRESH_TOKEN_REVOKED"))
		}
		var role string
		var verified bool
		if err = tx.QueryRow(c.UserContext(), `SELECT active_role,email_verified FROM users WHERE id=$1 FOR UPDATE`, userID).Scan(&role, &verified); err != nil || !verified {
			return c.Status(401).JSON(errJSON("ERR_USER_NOT_FOUND"))
		}
		response, err := createTokenPair(c.UserContext(), tx, userID, role)
		if err != nil {
			return c.Status(500).JSON(errJSON("ERR_TOKEN_ISSUE"))
		}
		if err = tx.Commit(c.UserContext()); err != nil {
			return c.Status(500).JSON(errJSON("ERR_DATABASE_QUERY"))
		}
		return c.JSON(response)
	})
	v1.Post("/auth/logout", func(c *fiber.Ctx) error {
		var body struct {
			RefreshToken string `json:"refresh_token"`
		}
		if err := c.BodyParser(&body); err != nil || body.RefreshToken == "" {
			return c.Status(400).JSON(errJSON("ERR_INVALID_REQUEST"))
		}
		secret := os.Getenv("JWT_REFRESH_SECRET")
		parsed, err := jwt.Parse(body.RefreshToken, func(token *jwt.Token) (any, error) {
			if token.Method.Alg() != jwt.SigningMethodHS256.Alg() {
				return nil, jwt.ErrSignatureInvalid
			}
			return []byte(secret), nil
		})
		if err != nil || !parsed.Valid {
			return c.Status(401).JSON(errJSON("ERR_INVALID_REFRESH_TOKEN"))
		}
		claims, ok := parsed.Claims.(jwt.MapClaims)
		if !ok || claims["token_type"] != "refresh" {
			return c.Status(401).JSON(errJSON("ERR_INVALID_REFRESH_TOKEN"))
		}
		userID, _ := claims["sub"].(string)
		jti, _ := claims["jti"].(string)
		if userID == "" || jti == "" {
			return c.Status(401).JSON(errJSON("ERR_INVALID_REFRESH_TOKEN"))
		}
		result, err := db.Exec(c.UserContext(), `UPDATE auth_refresh_tokens SET revoked_at=now() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL`, jti, userID)
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		if result.RowsAffected() == 0 {
			return c.Status(401).JSON(errJSON("ERR_REFRESH_TOKEN_REVOKED"))
		}
		return c.JSON(fiber.Map{"status": "SIGNED_OUT"})
	})

	v1.Post("/auth/password/forgot", func(c *fiber.Ctx) error {
		var body struct {
			Email string `json:"email"`
		}
		if err := c.BodyParser(&body); err != nil {
			return c.Status(400).JSON(errJSON("ERR_INVALID_REQUEST"))
		}
		email := strings.ToLower(strings.TrimSpace(body.Email))
		if _, err := mail.ParseAddress(email); err != nil {
			return c.Status(422).JSON(errJSON("ERR_INVALID_EMAIL"))
		}
		secret := os.Getenv("JWT_ACCESS_SECRET")
		if len(secret) < 32 {
			return c.Status(503).JSON(errJSON("ERR_AUTH_NOT_CONFIGURED"))
		}
		emailHash := authEmailHash(email, secret)
		var attempts int
		var window time.Time
		if err := db.QueryRow(c.UserContext(), `INSERT INTO auth_password_reset_attempts(email_hash,window_started_at,attempt_count) VALUES($1,now(),1) ON CONFLICT(email_hash) DO UPDATE SET window_started_at=CASE WHEN auth_password_reset_attempts.window_started_at<=now()-interval '15 minutes' THEN now() ELSE auth_password_reset_attempts.window_started_at END,attempt_count=CASE WHEN auth_password_reset_attempts.window_started_at<=now()-interval '15 minutes' THEN 1 ELSE auth_password_reset_attempts.attempt_count+1 END RETURNING attempt_count,window_started_at`, emailHash).Scan(&attempts, &window); err != nil {
			return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
		}
		// The response is intentionally identical for unknown, unverified and
		// throttled addresses so this endpoint cannot be used to enumerate
		// accounts. No email is sent once the window limit is reached.
		if attempts > 3 {
			return c.Status(202).JSON(fiber.Map{"status": "RESET_EMAIL_ACCEPTED"})
		}
		var userID string
		err := db.QueryRow(c.UserContext(), `SELECT id FROM users WHERE email=$1`, email).Scan(&userID)
		if errors.Is(err, pgx.ErrNoRows) {
			return c.Status(202).JSON(fiber.Map{"status": "RESET_EMAIL_ACCEPTED"})
		}
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
		}

		raw, err := passwordResetToken()
		if err != nil {
			return c.Status(500).JSON(errJSON("ERR_PASSWORD_RESET_FAILED"))
		}
		expiresAt := time.Now().UTC().Add(30 * time.Minute)
		if _, err = db.Exec(c.UserContext(), `UPDATE password_reset_tokens SET used_at=now() WHERE user_id=$1 AND used_at IS NULL`, userID); err != nil {
			return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
		}
		if _, err = db.Exec(c.UserContext(), `INSERT INTO password_reset_tokens(user_id,token_hash,expires_at) VALUES($1,$2,$3)`, userID, passwordResetTokenHash(raw), expiresAt); err != nil {
			return c.Status(503).JSON(errJSON("ERR_AUTH_UNAVAILABLE"))
		}
		frontend := strings.TrimRight(strings.TrimSpace(os.Getenv("PUBLIC_FRONTEND_URL")), "/")
		if frontend == "" {
			frontend = "http://localhost:3000"
		}
		resetURL := frontend + "/auth/reset-password?token=" + raw
		go func(to, link string, expiry time.Time) {
			if err := sendPasswordResetEmail(to, link, expiry); err != nil {
				log.Printf("password reset email delivery failed: %v", err)
			}
		}(email, resetURL, expiresAt)
		return c.Status(202).JSON(fiber.Map{"status": "RESET_EMAIL_ACCEPTED"})
	})

	v1.Post("/auth/password/reset", func(c *fiber.Ctx) error {
		var body struct {
			Token    string `json:"token"`
			Password string `json:"password"`
		}
		if err := c.BodyParser(&body); err != nil {
			return c.Status(400).JSON(errJSON("ERR_INVALID_REQUEST"))
		}
		token := strings.TrimSpace(body.Token)
		if len(token) < 32 || len(token) > 200 || len(body.Password) < 10 || len(body.Password) > 128 {
			return c.Status(422).JSON(errJSON("ERR_PASSWORD_RESET_INVALID"))
		}
		digest, err := hashPassword(body.Password)
		if err != nil {
			return c.Status(500).JSON(errJSON("ERR_PASSWORD_HASH"))
		}
		tx, err := db.Begin(c.UserContext())
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		defer tx.Rollback(c.UserContext())

		var tokenID, userID, email string
		var expiresAt time.Time
		err = tx.QueryRow(c.UserContext(), `SELECT t.id,t.user_id,u.email,t.expires_at FROM password_reset_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=$1 AND t.used_at IS NULL FOR UPDATE OF t`, passwordResetTokenHash(token)).Scan(&tokenID, &userID, &email, &expiresAt)
		if errors.Is(err, pgx.ErrNoRows) {
			return c.Status(400).JSON(errJSON("ERR_PASSWORD_RESET_INVALID"))
		}
		if err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		if !expiresAt.After(time.Now()) {
			_, _ = tx.Exec(c.UserContext(), `UPDATE password_reset_tokens SET used_at=now() WHERE id=$1`, tokenID)
			_ = tx.Commit(c.UserContext())
			return c.Status(400).JSON(errJSON("ERR_PASSWORD_RESET_EXPIRED"))
		}
		if _, err = tx.Exec(c.UserContext(), `UPDATE users SET password_hash=$2,updated_at=now() WHERE id=$1`, userID, digest); err != nil {
			return c.Status(500).JSON(errJSON("ERR_PASSWORD_RESET_FAILED"))
		}
		if _, err = tx.Exec(c.UserContext(), `UPDATE password_reset_tokens SET used_at=now() WHERE id=$1`, tokenID); err != nil {
			return c.Status(500).JSON(errJSON("ERR_PASSWORD_RESET_FAILED"))
		}
		// A reset signs the account out everywhere. The user must sign in again
		// with the new password, which also proves the new credential works.
		if _, err = tx.Exec(c.UserContext(), `UPDATE auth_refresh_tokens SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL`, userID); err != nil {
			return c.Status(500).JSON(errJSON("ERR_PASSWORD_RESET_FAILED"))
		}
		if err = tx.Commit(c.UserContext()); err != nil {
			return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
		}
		if secret := os.Getenv("JWT_ACCESS_SECRET"); len(secret) >= 32 {
			_, _ = db.Exec(c.UserContext(), `DELETE FROM auth_login_attempts WHERE email_hash=$1`, authEmailHash(email, secret))
		}
		return c.JSON(fiber.Map{"status": "PASSWORD_RESET"})
	})
}

func authEmailHash(email, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write([]byte(strings.ToLower(strings.TrimSpace(email))))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func retryAfterSeconds(windowStart time.Time, window time.Duration) int {
	seconds := int(time.Until(windowStart.Add(window)).Seconds())
	if seconds < 1 {
		return 1
	}
	return seconds
}

func burnPasswordCheck(password string) {
	// Keep unknown-account failures close to the Argon2 cost of known accounts
	// so login response times reveal less information about registered emails.
	_, _ = argon2.IDKey([]byte(password), []byte("DE-RIDE-login-placeholder"), 3, 64*1024, 2, 32), error(nil)
}

func pruneAuthLoginAttempts(db *pgxpool.Pool) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, _ = db.Exec(ctx, `DELETE FROM auth_login_attempts WHERE window_started_at<now()-interval '24 hours'`)
	_, _ = db.Exec(ctx, `DELETE FROM auth_registration_attempts WHERE window_started_at<now()-interval '24 hours'`)
	_, _ = db.Exec(ctx, `DELETE FROM auth_password_reset_attempts WHERE window_started_at<now()-interval '24 hours'`)
	_, _ = db.Exec(ctx, `DELETE FROM password_reset_tokens WHERE expires_at<now()-interval '24 hours'`)
}

func issueToken(c *fiber.Ctx, userID, role string, db *pgxpool.Pool) error {
	if role == "" {
		if err := db.QueryRow(c.UserContext(), `SELECT active_role FROM users WHERE id=$1`, userID).Scan(&role); err != nil {
			return c.Status(401).JSON(errJSON("ERR_USER_NOT_FOUND"))
		}
	}
	if len(os.Getenv("JWT_ACCESS_SECRET")) < 32 || len(os.Getenv("JWT_REFRESH_SECRET")) < 32 {
		return c.Status(503).JSON(errJSON("ERR_AUTH_NOT_CONFIGURED"))
	}
	tx, err := db.Begin(c.UserContext())
	if err != nil {
		return c.Status(503).JSON(errJSON("ERR_DATABASE_UNAVAILABLE"))
	}
	defer tx.Rollback(c.UserContext())
	response, err := createTokenPair(c.UserContext(), tx, userID, role)
	if err != nil {
		return c.Status(500).JSON(errJSON("ERR_TOKEN_ISSUE"))
	}
	if err = tx.Commit(c.UserContext()); err != nil {
		return c.Status(500).JSON(errJSON("ERR_DATABASE_QUERY"))
	}
	return c.JSON(response)
}

func createTokenPair(ctx context.Context, tx pgx.Tx, userID, role string) (fiber.Map, error) {
	if len(os.Getenv("JWT_ACCESS_SECRET")) < 32 || len(os.Getenv("JWT_REFRESH_SECRET")) < 32 {
		return nil, fmt.Errorf("JWT secrets must be at least 32 characters")
	}
	now := time.Now().UTC()
	accessExpiry := now.Add(60 * time.Minute)
	refreshExpiry := now.Add(30 * 24 * time.Hour)
	refreshID, err := newUUID()
	if err != nil {
		return nil, err
	}
	access := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": userID, "role": role, "sid": refreshID, "exp": accessExpiry.Unix(), "iat": now.Unix()})
	accessToken, err := access.SignedString([]byte(os.Getenv("JWT_ACCESS_SECRET")))
	if err != nil {
		return nil, err
	}
	refresh := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": userID, "token_type": "refresh", "jti": refreshID, "exp": refreshExpiry.Unix(), "iat": now.Unix()})
	refreshToken, err := refresh.SignedString([]byte(os.Getenv("JWT_REFRESH_SECRET")))
	if err != nil {
		return nil, err
	}
	if _, err = tx.Exec(ctx, `INSERT INTO auth_refresh_tokens(id,user_id,expires_at) VALUES($1,$2,$3)`, refreshID, userID, refreshExpiry); err != nil {
		return nil, err
	}
	return fiber.Map{"access_token": accessToken, "refresh_token": refreshToken, "token_type": "Bearer", "expires_in": 3600, "refresh_expires_in": 2592000, "active_role": role}, nil
}

func newUUID() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:]), nil
}

func hashPassword(password string) (string, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	const rounds uint32 = 3
	digest := argon2.IDKey([]byte(password), salt, rounds, 64*1024, 2, 32)
	return fmt.Sprintf("argon2id$v=19$m=65536,t=%d,p=2$%s$%s", rounds, base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(digest)), nil
}
func verifyPassword(password, encoded string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 5 || parts[0] != "argon2id" || parts[1] != "v=19" {
		return false
	}
	var rounds uint32
	var memory uint32 = 65536
	var threads uint8 = 2
	if _, err := fmt.Sscanf(parts[2], "m=%d,t=%d,p=%d", &memory, &rounds, &threads); err != nil || rounds < 1 || rounds > 6 || memory < 32768 || memory > 131072 {
		return false
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[3])
	if err != nil {
		return false
	}
	want, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return false
	}
	got := argon2.IDKey([]byte(password), salt, rounds, memory, threads, uint32(len(want)))
	return hmac.Equal(got, want)
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func isEmailUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505" && pgErr.ConstraintName == "users_email_key"
}

func releaseFailedOTPRequest(ctx context.Context, db *pgxpool.Pool, emailHash string) {
	if _, err := db.Exec(ctx, `UPDATE auth_registration_attempts SET attempt_count=GREATEST(attempt_count-1,0) WHERE email_hash=$1`, emailHash); err != nil {
		log.Printf("failed to release undelivered verification-code request: %v", err)
	}
}

func otpCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n.Int64()), nil
}

func replacePendingOTP(ctx context.Context, db *pgxpool.Pool, userID string) (string, int32, error) {
	code, err := otpCode()
	if err != nil {
		return "", 0, fmt.Errorf("generate verification code: %w", err)
	}
	expiryMinutes := envInt32("OTP_EXPIRY_MINUTES", 10)
	tx, err := db.Begin(ctx)
	if err != nil {
		return "", 0, fmt.Errorf("begin verification-code transaction: %w", err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `UPDATE email_otps SET consumed_at=now() WHERE user_id=$1 AND consumed_at IS NULL`, userID); err != nil {
		return "", 0, fmt.Errorf("expire previous verification codes: %w", err)
	}
	if _, err = tx.Exec(ctx, `INSERT INTO email_otps(user_id,otp_hash,expires_at) VALUES($1,$2,now()+make_interval(mins=>$3))`, userID, otpHash(code), expiryMinutes); err != nil {
		return "", 0, fmt.Errorf("store verification code: %w", err)
	}
	if err = tx.Commit(ctx); err != nil {
		return "", 0, fmt.Errorf("commit verification-code transaction: %w", err)
	}
	return code, expiryMinutes, nil
}
func otpHash(code string) string {
	mac := hmac.New(sha256.New, []byte(os.Getenv("JWT_ACCESS_SECRET")))
	mac.Write([]byte(code))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func normalizeNigerianPhone(value string) string {
	value = strings.TrimSpace(value)
	var digits strings.Builder
	for _, char := range value {
		if char >= '0' && char <= '9' {
			digits.WriteRune(char)
			continue
		}
		if char == '+' || char == ' ' || char == '-' || char == '(' || char == ')' {
			continue
		}
		return ""
	}
	number := digits.String()
	if strings.HasPrefix(number, "0") && len(number) == 11 {
		number = "234" + number[1:]
	}
	if strings.HasPrefix(number, "234") && len(number) >= 13 && len(number) <= 15 {
		return "+" + number
	}
	return ""
}

func sendTransactionalEmail(to, subject, body string) error {
	paragraphs := strings.Split(body, "\n\n")
	var content strings.Builder
	for _, paragraph := range paragraphs {
		content.WriteString(`<p style="margin:0 0 16px;color:#d6e2e5;font-size:15px;line-height:1.75">`)
		content.WriteString(strings.ReplaceAll(html.EscapeString(paragraph), "\n", "<br>"))
		content.WriteString("</p>")
	}
	return sendTransactionalEmailHTML(to, subject, body, content.String(), "Your DE RIDE account")
}

func sendTransactionalEmailHTML(to, subject, plainBody, content, preheader string) error {
	host := os.Getenv("SMTP_HOST")
	user := os.Getenv("SMTP_USER")
	pass := os.Getenv("SMTP_PASS")
	port := os.Getenv("SMTP_PORT")
	if host == "" || user == "" || pass == "" {
		return fmt.Errorf("SMTP credentials are not configured")
	}
	if port == "" {
		port = "465"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	d := net.Dialer{Timeout: 10 * time.Second}
	conn, err := d.DialContext(ctx, "tcp", net.JoinHostPort(host, port))
	if err != nil {
		return err
	}
	defer conn.Close()
	if deadline, ok := ctx.Deadline(); ok {
		if err = conn.SetDeadline(deadline); err != nil {
			return fmt.Errorf("set SMTP connection deadline: %w", err)
		}
	}
	tlsConn := tls.Client(conn, &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12})
	if err = tlsConn.HandshakeContext(ctx); err != nil {
		return err
	}
	client, err := smtp.NewClient(tlsConn, host)
	if err != nil {
		return err
	}
	defer client.Close()
	auth := smtp.PlainAuth("", user, pass, host)
	if err = client.Auth(auth); err != nil {
		return err
	}
	toAddress, err := mail.ParseAddress(to)
	if err != nil {
		return fmt.Errorf("invalid email recipient: %w", err)
	}
	fromEmail := os.Getenv("SMTP_FROM_EMAIL")
	if fromEmail == "" {
		fromEmail = user
	}
	fromAddress, err := mail.ParseAddress(fromEmail)
	if err != nil || fromAddress.Address != fromEmail {
		return fmt.Errorf("SMTP_FROM_EMAIL must be a valid email address")
	}
	if err = client.Mail(fromAddress.Address); err != nil {
		return err
	}
	if err = client.Rcpt(toAddress.Address); err != nil {
		return err
	}
	writer, err := client.Data()
	if err != nil {
		return err
	}
	fromName := os.Getenv("SMTP_FROM_NAME")
	if fromName == "" {
		fromName = "DE RIDE"
	}
	frontend := strings.TrimRight(strings.TrimSpace(os.Getenv("PUBLIC_FRONTEND_URL")), "/")
	logoURL := ""
	if strings.HasPrefix(frontend, "https://") {
		logoURL = frontend + "/icons/deride.svg"
	}
	message, err := buildBrandedEmail(fromName, fromAddress.Address, toAddress.Address, subject, plainBody, content, preheader, logoURL)
	if err != nil {
		return err
	}
	if _, err = io.WriteString(writer, message); err != nil {
		return err
	}
	return writer.Close()
}

func buildBrandedEmail(fromName, fromEmail, to, subject, plainBody, content, preheader, logoURL string) (string, error) {
	boundaryWriter := multipart.NewWriter(io.Discard)
	boundary := boundaryWriter.Boundary()
	var body strings.Builder
	parts := multipart.NewWriter(&body)
	if err := parts.SetBoundary(boundary); err != nil {
		return "", err
	}
	plainHeader := textproto.MIMEHeader{}
	plainHeader.Set("Content-Type", "text/plain; charset=UTF-8")
	plainHeader.Set("Content-Transfer-Encoding", "quoted-printable")
	plainPart, err := parts.CreatePart(plainHeader)
	if err != nil {
		return "", err
	}
	plainEncoder := quotedprintable.NewWriter(plainPart)
	if _, err = io.WriteString(plainEncoder, plainBody+"\r\n"); err != nil {
		return "", err
	}
	if err = plainEncoder.Close(); err != nil {
		return "", err
	}
	htmlHeader := textproto.MIMEHeader{}
	htmlHeader.Set("Content-Type", "text/html; charset=UTF-8")
	htmlHeader.Set("Content-Transfer-Encoding", "quoted-printable")
	htmlPart, err := parts.CreatePart(htmlHeader)
	if err != nil {
		return "", err
	}
	htmlEncoder := quotedprintable.NewWriter(htmlPart)
	if _, err = io.WriteString(htmlEncoder, brandedEmailHTML(fromName, content, preheader, logoURL)); err != nil {
		return "", err
	}
	if err = htmlEncoder.Close(); err != nil {
		return "", err
	}
	if err = parts.Close(); err != nil {
		return "", err
	}
	from := (&mail.Address{Name: fromName, Address: fromEmail}).String()
	return fmt.Sprintf("From: %s\r\nTo: %s\r\nSubject: %s\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=%q\r\n\r\n%s", from, to, mime.QEncoding.Encode("UTF-8", subject), boundary, body.String()), nil
}

func brandedEmailHTML(fromName, content, preheader, logoURL string) string {
	logo := `<span style="display:inline-block;width:42px;height:42px;line-height:42px;border-radius:13px;background:#183f43;color:#7ee0ce;text-align:center;font-size:17px;font-weight:900;letter-spacing:-2px">DR</span>`
	if logoURL != "" {
		logo = fmt.Sprintf(`<img src="%s" width="46" height="46" alt="DE RIDE logo" style="display:block;width:46px;height:46px;border:0;border-radius:13px">`, html.EscapeString(logoURL))
	}
	return fmt.Sprintf(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"></head><body style="margin:0;padding:0;background:#10191d;font-family:Arial,Helvetica,sans-serif;color:#f4f8f8"><div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">%s</div><table role="presentation" width="100%%" cellspacing="0" cellpadding="0" border="0" style="background:#10191d"><tr><td align="center" style="padding:34px 14px"><table role="presentation" width="100%%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#172328;border:1px solid #2a3d42;border-radius:20px;overflow:hidden"><tr><td style="padding:25px 30px 22px;border-bottom:1px solid #2b3c41"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td style="vertical-align:middle;padding-right:12px">%s</td><td style="vertical-align:middle"><div style="font-size:17px;line-height:1;font-weight:900;letter-spacing:.06em;color:#f3f8f8">DE <span style="color:#49c2bb">RIDE</span></div><div style="margin-top:6px;font-size:9px;letter-spacing:.2em;color:#91a8ad">MOVE WITH CONFIDENCE</div></td></tr></table></td></tr><tr><td style="padding:34px 30px 12px"><div style="display:inline-block;padding:7px 11px;border-radius:20px;background:#163a38;color:#75d8bf;font-size:10px;font-weight:700;letter-spacing:.13em">&#128663; &nbsp; YOUR JOURNEY, CONNECTED</div><div style="height:18px;line-height:18px;color:#42b9b2;font-size:13px;letter-spacing:5px">&#9679; &#9472;&#9472;&#9472;&#9472;&#9472;&#9472;&#9472; &#9679;</div>%s</td></tr><tr><td style="padding:10px 30px 28px"><div style="border-top:1px solid #2b3c41;padding-top:17px;color:#91a5aa;font-size:12px;line-height:1.7">Need a hand? <a href="mailto:elversetechnologies@gmail.com" style="color:#75d8cf;text-decoration:none">Contact DE RIDE support</a>.<br>Travel easy. We have your back. <span style="color:#f27b81">&#10084;</span></div></td></tr><tr><td style="padding:15px 30px;background:#121c20;color:#71868b;font-size:10px;line-height:1.6">This message was sent by %s for your account security. Please do not reply with passwords or verification codes.</td></tr></table><div style="padding:17px;color:#63777c;font-size:10px;letter-spacing:.08em">&#128205; BUILT FOR THE WAY YOU MOVE &nbsp; &#8226; &nbsp; DE RIDE</div></td></tr></table></body></html>`, html.EscapeString(preheader), logo, content, html.EscapeString(fromName))
}

func sendOTP(to, code string) error {
	minutes := envInt32("OTP_EXPIRY_MINUTES", 10)
	body := fmt.Sprintf("Your DE RIDE verification code is %s. It expires in %d minutes. If you did not request it, ignore this email.", code, minutes)
	content := fmt.Sprintf(`<h1 style="margin:0 0 10px;color:#f5f8f8;font-size:28px;line-height:1.2;letter-spacing:-.04em">One quick stop before you go</h1><p style="margin:0 0 22px;color:#a8b9bd;font-size:15px;line-height:1.7">Use this one-time code to verify your email and get moving with DE RIDE.</p><div style="padding:22px 16px;border:1px solid #315154;border-radius:15px;background:#122326;text-align:center"><div style="font-size:10px;font-weight:700;letter-spacing:.18em;color:#74d7c9">YOUR 6-DIGIT VERIFICATION CODE</div><div style="padding-top:12px;color:#f5f8f8;font-size:38px;font-weight:800;letter-spacing:.25em">%s</div></div><p style="margin:18px 0 0;color:#9aadb1;font-size:13px;line-height:1.7">&#9201; This code expires in <strong style="color:#f4ca87">%d minutes</strong>. For your safety, never share it with anyone.</p><div style="margin-top:22px;padding:13px 15px;border-left:3px solid #f17881;background:#211f25;color:#c4b7ba;font-size:12px;line-height:1.6">&#128737; If you did not start this trip, you can ignore this email. Your account stays protected.</div>`, html.EscapeString(code), minutes)
	return sendTransactionalEmailHTML(to, "Your DE RIDE verification code", body, content, "Your DE RIDE code is ready. Verify your email and get moving.")
}

func passwordResetToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

func passwordResetTokenHash(token string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(token)))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func sendPasswordResetEmail(to, resetURL string, expiresAt time.Time) error {
	wat := expiresAt.In(time.FixedZone("WAT", 60*60)).Format("2 Jan 2006 15:04")
	body := fmt.Sprintf("We received a request to reset the DE RIDE password for this email address.\n\nOpen this link to choose a new password:\n%s\n\nThe link expires at %s (WAT) and can be used once. If you did not request a reset, ignore this email; your password has not changed. Never share this link with anyone.", resetURL, wat)
	content := fmt.Sprintf(`<h1 style="margin:0 0 10px;color:#f5f8f8;font-size:28px;line-height:1.2;letter-spacing:-.04em">Let’s get you back on the road</h1><p style="margin:0 0 22px;color:#a8b9bd;font-size:15px;line-height:1.7">We received a request to reset your DE RIDE password. Use the secure link below to choose a new one.</p><p style="margin:0 0 22px"><a href="%s" style="display:inline-block;padding:15px 23px;border-radius:9px;background:#53c8bd;color:#102023;text-decoration:none;font-size:14px;font-weight:800">&#128741; &nbsp; Reset my password</a></p><div style="padding:14px 16px;border-radius:10px;background:#122326;color:#afc0c3;font-size:13px;line-height:1.7">&#9201; Link expires <strong style="color:#f4ca87">%s WAT</strong> and works once. If the button does not work, copy this link into your browser:<br><a href="%s" style="color:#75d8cf;word-break:break-all">%s</a></div><p style="margin:20px 0 0;color:#9aadb1;font-size:13px;line-height:1.7">If you did not request a password reset, ignore this email. Your password has not changed.</p>`, html.EscapeString(resetURL), html.EscapeString(wat), html.EscapeString(resetURL), html.EscapeString(resetURL))
	return sendTransactionalEmailHTML(to, "Reset your DE RIDE password", body, content, "A secure password reset link for your DE RIDE account.")
}
