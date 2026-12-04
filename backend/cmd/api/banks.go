package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// The bank directory lives in Neon. Requests read it from Postgres, so the
// withdrawal form never waits on Paystack. A background worker refreshes the
// table from Paystack's NGN bank list and records the sync outcome.
const (
	bankCatalogRefreshInterval = 6 * time.Hour
	bankCatalogStaleAfter      = 24 * time.Hour
	bankCatalogRetryAfter      = 5 * time.Minute
)

var bankCatalogSync struct {
	mu sync.Mutex
}

// listBankCatalog reads every active bank from Neon in display order.
func listBankCatalog(ctx context.Context, db *pgxpool.Pool) ([]paystackBank, time.Time, error) {
	rows, err := db.Query(ctx, `
		SELECT id,name,COALESCE(slug,''),code,COALESCE(longcode,''),COALESCE(type,'nuban'),
		       COALESCE(currency,'NGN'),COALESCE(country,'Nigeria'),active,supports_transfer,
		       available_for_direct_debit,pay_with_bank,is_deleted,synced_at
		FROM banks
		WHERE active AND NOT is_deleted
		ORDER BY name,code`)
	if err != nil {
		return nil, time.Time{}, err
	}
	defer rows.Close()

	banks := make([]paystackBank, 0, 300)
	var newest time.Time
	for rows.Next() {
		var bank paystackBank
		var synced time.Time
		if err = rows.Scan(
			&bank.ID, &bank.Name, &bank.Slug, &bank.Code, &bank.Longcode, &bank.Type,
			&bank.Currency, &bank.Country, &bank.Active, &bank.SupportsTransfer,
			&bank.AvailableForDirectDebit, &bank.PayWithBank, &bank.IsDeleted, &synced,
		); err != nil {
			return nil, time.Time{}, err
		}
		if synced.After(newest) {
			newest = synced
		}
		banks = append(banks, bank)
	}
	if err = rows.Err(); err != nil {
		return nil, time.Time{}, err
	}
	return banks, newest, nil
}

func bankCatalogNeedsRefresh(ctx context.Context, db *pgxpool.Pool) bool {
	var lastSynced, lastAttempt *time.Time
	var bankCount int
	if err := db.QueryRow(ctx, `SELECT last_synced_at,last_attempt_at,bank_count FROM bank_sync_state WHERE id=1`).Scan(&lastSynced, &lastAttempt, &bankCount); err != nil {
		return true
	}
	if lastAttempt != nil && time.Since(*lastAttempt) < bankCatalogRetryAfter {
		return false
	}
	return bankCount <= 0 || lastSynced == nil || time.Since(*lastSynced) > bankCatalogStaleAfter
}

// syncBankCatalog upserts Paystack's current bank list and retires banks that no
// longer appear in it. The caller must hold bankCatalogSync.mu.
func syncBankCatalog(ctx context.Context, db *pgxpool.Pool) (int, error) {
	if !requirePaystack() {
		return 0, fmt.Errorf("paystack is not configured")
	}
	banks, err := paystackBanks(ctx)
	if err != nil {
		return 0, err
	}

	type catalogRow struct {
		ID                      int64      `json:"id"`
		Code                    string     `json:"code"`
		Name                    string     `json:"name"`
		Slug                    string     `json:"slug"`
		Longcode                string     `json:"longcode"`
		Type                    string     `json:"type"`
		Currency                string     `json:"currency"`
		Country                 string     `json:"country"`
		Active                  bool       `json:"active"`
		SupportsTransfer        bool       `json:"supports_transfer"`
		AvailableForDirectDebit bool       `json:"available_for_direct_debit"`
		PayWithBank             bool       `json:"pay_with_bank"`
		IsDeleted               bool       `json:"is_deleted"`
		ProviderCreatedAt       *time.Time `json:"provider_created_at"`
		ProviderUpdatedAt       *time.Time `json:"provider_updated_at"`
	}

	rows := make([]catalogRow, 0, len(banks))
	ids := make([]int64, 0, len(banks))
	seen := make(map[int64]struct{}, len(banks))
	for _, bank := range banks {
		if bank.ID <= 0 || strings.TrimSpace(bank.Code) == "" || strings.TrimSpace(bank.Name) == "" {
			continue
		}
		if _, duplicate := seen[bank.ID]; duplicate {
			continue
		}
		seen[bank.ID] = struct{}{}
		ids = append(ids, bank.ID)
		rows = append(rows, catalogRow{
			ID: bank.ID, Code: bank.Code, Name: bank.Name, Slug: bank.Slug,
			Longcode: bank.Longcode, Type: bank.Type, Currency: bank.Currency,
			Country: bank.Country, Active: bank.Active, SupportsTransfer: bank.SupportsTransfer,
			AvailableForDirectDebit: bank.AvailableForDirectDebit, PayWithBank: bank.PayWithBank,
			IsDeleted: bank.IsDeleted, ProviderCreatedAt: bank.ProviderCreatedAt,
			ProviderUpdatedAt: bank.ProviderUpdatedAt,
		})
	}
	if len(rows) == 0 {
		return 0, fmt.Errorf("paystack returned no usable banks")
	}
	payload, err := json.Marshal(rows)
	if err != nil {
		return 0, err
	}

	tx, err := db.Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)

	// One round trip for the whole catalog instead of 299 individual Execs.
	if _, err = tx.Exec(ctx, `
		INSERT INTO banks (
			id,code,name,slug,longcode,type,currency,country,active,supports_transfer,
			available_for_direct_debit,pay_with_bank,is_deleted,provider_created_at,
			provider_updated_at,synced_at,updated_at
		)
		SELECT id,code,name,slug,longcode,type,currency,country,active,supports_transfer,
		       available_for_direct_debit,pay_with_bank,is_deleted,provider_created_at,
		       provider_updated_at,now(),now()
		FROM jsonb_to_recordset($1::jsonb) AS x(
			id bigint,code text,name text,slug text,longcode text,type text,currency text,
			country text,active boolean,supports_transfer boolean,
			available_for_direct_debit boolean,pay_with_bank boolean,is_deleted boolean,
			provider_created_at timestamptz,provider_updated_at timestamptz
		)
		ON CONFLICT (id) DO UPDATE SET
			code=EXCLUDED.code,name=EXCLUDED.name,slug=EXCLUDED.slug,longcode=EXCLUDED.longcode,
			type=EXCLUDED.type,currency=EXCLUDED.currency,country=EXCLUDED.country,
			active=EXCLUDED.active,supports_transfer=EXCLUDED.supports_transfer,
			available_for_direct_debit=EXCLUDED.available_for_direct_debit,
			pay_with_bank=EXCLUDED.pay_with_bank,is_deleted=EXCLUDED.is_deleted,
			provider_created_at=EXCLUDED.provider_created_at,
			provider_updated_at=EXCLUDED.provider_updated_at,
			synced_at=now(),updated_at=now()`, payload); err != nil {
		return 0, err
	}
	if _, err = tx.Exec(ctx, `UPDATE banks SET active=false,is_deleted=true,updated_at=now() WHERE NOT (id = ANY($1)) AND (active OR NOT is_deleted)`, ids); err != nil {
		return 0, err
	}
	if _, err = tx.Exec(ctx, `
		INSERT INTO bank_sync_state (id,last_synced_at,last_attempt_at,last_error,bank_count,updated_at)
		VALUES (1,now(),now(),NULL,$1,now())
		ON CONFLICT (id) DO UPDATE SET
			last_synced_at=now(),last_attempt_at=now(),last_error=NULL,
			bank_count=EXCLUDED.bank_count,updated_at=now()`, len(ids)); err != nil {
		return 0, err
	}
	if err = tx.Commit(ctx); err != nil {
		return 0, err
	}
	return len(ids), nil
}

// refreshBankCatalog serialises provider syncs and records failures for ops.
func refreshBankCatalog(ctx context.Context, db *pgxpool.Pool) (int, error) {
	bankCatalogSync.mu.Lock()
	defer bankCatalogSync.mu.Unlock()

	count, err := syncBankCatalog(ctx, db)
	if err != nil {
		_, _ = db.Exec(ctx, `
			INSERT INTO bank_sync_state (id,last_attempt_at,last_error,updated_at)
			VALUES (1,now(),$1,now())
			ON CONFLICT (id) DO UPDATE SET
				last_attempt_at=now(),last_error=EXCLUDED.last_error,updated_at=now()`, err.Error())
	}
	return count, err
}

func refreshBankCatalogIfStale(ctx context.Context, db *pgxpool.Pool) {
	if !requirePaystack() || !bankCatalogNeedsRefresh(ctx, db) {
		return
	}
	if _, err := refreshBankCatalog(ctx, db); err != nil {
		log.Printf("bank catalog refresh: %v", err)
	}
}

// triggerBankCatalogRefresh kicks off one background refresh without making the
// request wait on Paystack. The existing Neon rows are served immediately.
func triggerBankCatalogRefresh(ctx context.Context, db *pgxpool.Pool) {
	if !requirePaystack() || !bankCatalogNeedsRefresh(ctx, db) || !bankCatalogSync.mu.TryLock() {
		return
	}
	go func() {
		defer bankCatalogSync.mu.Unlock()
		refreshCtx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
		defer cancel()
		if !bankCatalogNeedsRefresh(refreshCtx, db) {
			return
		}
		if _, err := syncBankCatalog(refreshCtx, db); err != nil {
			_, _ = db.Exec(refreshCtx, `
				INSERT INTO bank_sync_state (id,last_attempt_at,last_error,updated_at)
				VALUES (1,now(),$1,now())
				ON CONFLICT (id) DO UPDATE SET
					last_attempt_at=now(),last_error=EXCLUDED.last_error,updated_at=now()`, err.Error())
			log.Printf("bank catalog refresh: %v", err)
		}
	}()
}

// startBankCatalogSync keeps Neon warm without blocking startup.
func startBankCatalogSync(db *pgxpool.Pool) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		refreshBankCatalogIfStale(ctx, db)
		cancel()

		ticker := time.NewTicker(bankCatalogRefreshInterval)
		defer ticker.Stop()
		for range ticker.C {
			if !requirePaystack() {
				continue
			}
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			if _, err := refreshBankCatalog(ctx, db); err != nil {
				log.Printf("bank catalog refresh: %v", err)
			}
			cancel()
		}
	}()
}

// ensureBankCatalog serves Neon and refreshes it opportunistically. A single
// instance performs the provider call while other instances keep serving the
// existing rows.
func ensureBankCatalog(ctx context.Context, db *pgxpool.Pool) ([]paystackBank, time.Time, error) {
	banks, synced, err := listBankCatalog(ctx, db)
	if err != nil {
		return nil, time.Time{}, err
	}
	if !requirePaystack() {
		return banks, synced, nil
	}
	if len(banks) == 0 {
		if _, err = refreshBankCatalog(ctx, db); err != nil {
			return nil, time.Time{}, err
		}
		return listBankCatalog(ctx, db)
	}
	triggerBankCatalogRefresh(ctx, db)
	return banks, synced, nil
}
