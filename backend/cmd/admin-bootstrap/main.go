// Command admin-bootstrap provisions the first administrator from a deployment
// secret. It is intentionally separate from the public API and never prints the
// supplied password or its hash.
package main

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/argon2"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "admin bootstrap failed:", err)
		os.Exit(1)
	}
	fmt.Println("Administrator provisioned. Remove ADMIN_BOOTSTRAP_PASSWORD from the environment and store the new password in your password manager.")
}

func run() error {
	dsn := strings.TrimSpace(os.Getenv("DATABASE_URL"))
	email := strings.ToLower(strings.TrimSpace(os.Getenv("ADMIN_BOOTSTRAP_EMAIL")))
	password := os.Getenv("ADMIN_BOOTSTRAP_PASSWORD")
	if dsn == "" || email == "" || password == "" {
		return errors.New("DATABASE_URL, ADMIN_BOOTSTRAP_EMAIL, and ADMIN_BOOTSTRAP_PASSWORD are required")
	}
	if len(password) < 16 || len(password) > 128 {
		return errors.New("use a new password between 16 and 128 characters")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		return errors.New("database connection failed")
	}
	defer db.Close()
	if err := db.Ping(ctx); err != nil {
		return errors.New("database is unavailable")
	}
	var approved bool
	if err := db.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM admin_bootstrap_allowlist WHERE email=$1)`, email).Scan(&approved); err != nil {
		return errors.New("bootstrap allowlist is unavailable; apply database migrations first")
	}
	if !approved {
		return errors.New("email is not on the administrator bootstrap allowlist")
	}
	hash, err := hashPassword(password)
	if err != nil {
		return errors.New("password hashing failed")
	}

	tx, err := db.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.Serializable})
	if err != nil {
		return errors.New("could not start bootstrap transaction")
	}
	defer tx.Rollback(ctx)
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM users WHERE email=$1)`, email).Scan(&exists); err != nil {
		return errors.New("could not check existing account")
	}
	if exists {
		return errors.New("an account already uses this email; no role or password was changed")
	}
	var userID string
	if err := tx.QueryRow(ctx, `INSERT INTO users(email,password_hash,active_role,roles,email_verified,display_name) VALUES($1,$2,'ADMIN',ARRAY['ADMIN']::text[],true,'DE RIDE Administrator') RETURNING id`, email, hash).Scan(&userID); err != nil {
		return errors.New("administrator account could not be created")
	}
	if _, err := tx.Exec(ctx, `INSERT INTO role_audit_log(user_id,actor_id,action,role,note) VALUES($1,$1,'GRANTED','ADMIN','One-time allow-listed bootstrap')`, userID); err != nil {
		return errors.New("administrator audit record could not be written")
	}
	if err := tx.Commit(ctx); err != nil {
		return errors.New("administrator transaction could not be committed")
	}
	return nil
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
