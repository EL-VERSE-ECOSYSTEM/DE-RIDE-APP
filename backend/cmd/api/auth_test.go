package main

import (
	"fmt"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestIsEmailUniqueViolation(t *testing.T) {
	tests := []struct {
		name string
		err  error
		want bool
	}{
		{
			name: "email unique constraint",
			err:  &pgconn.PgError{Code: "23505", ConstraintName: "users_email_key"},
			want: true,
		},
		{
			name: "phone unique constraint",
			err:  &pgconn.PgError{Code: "23505", ConstraintName: "users_phone_number_unique_idx"},
		},
		{
			name: "other database error",
			err:  fmt.Errorf("insert user: %w", &pgconn.PgError{Code: "08006"}),
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			if got := isEmailUniqueViolation(tt.err); got != tt.want {
				t.Fatalf("isEmailUniqueViolation() = %t, want %t", got, tt.want)
			}
		})
	}
}

func TestSendTransactionalEmailRequiresSMTPConfiguration(t *testing.T) {
	t.Setenv("SMTP_HOST", "")
	t.Setenv("SMTP_USER", "")
	t.Setenv("SMTP_PASS", "")
	t.Setenv("SMTP_PORT", "")

	if err := sendTransactionalEmail("rider@example.com", "DE RIDE", "verification"); err == nil {
		t.Fatal("sendTransactionalEmail() succeeded without SMTP configuration")
	}
}
