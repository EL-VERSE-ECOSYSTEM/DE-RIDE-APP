package realtime

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Envelope is the payload published on the Postgres NOTIFY channel. Every API
// instance receives it and fans it out to the local clients in that room, so a
// WebSocket client no longer depends on which process handled its request.
type Envelope struct {
	Room    string          `json:"room"`
	Payload json.RawMessage `json:"payload"`
}

const maxNotifyBytes = 7500 // pg_notify payload limit is 8000 bytes; leave headroom.

// EncodeEnvelope builds a NOTIFY payload for a room broadcast.
func EncodeEnvelope(room string, payload any) ([]byte, error) {
	if room == "" {
		return nil, errors.New("realtime: empty room")
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("realtime: marshal payload: %w", err)
	}
	envelope, err := json.Marshal(Envelope{Room: room, Payload: raw})
	if err != nil {
		return nil, fmt.Errorf("realtime: marshal envelope: %w", err)
	}
	if len(envelope) > maxNotifyBytes {
		return nil, fmt.Errorf("realtime: payload too large for pg_notify (%d bytes)", len(envelope))
	}
	return envelope, nil
}

// DecodeEnvelope parses a NOTIFY payload received by another API instance.
func DecodeEnvelope(raw []byte) (Envelope, error) {
	var envelope Envelope
	if err := json.Unmarshal(raw, &envelope); err != nil {
		return envelope, fmt.Errorf("realtime: decode envelope: %w", err)
	}
	if envelope.Room == "" || len(envelope.Payload) == 0 {
		return envelope, errors.New("realtime: incomplete envelope")
	}
	return envelope, nil
}

// Publish sends a room event to all API instances listening on the channel.
func Publish(ctx context.Context, db *pgxpool.Pool, channel string, room string, payload any) error {
	raw, err := EncodeEnvelope(room, payload)
	if err != nil {
		return err
	}
	_, err = db.Exec(ctx, "SELECT pg_notify($1, $2)", channel, string(raw))
	if err != nil {
		return fmt.Errorf("realtime: publish: %w", err)
	}
	return nil
}

// Listen keeps a dedicated connection on the NOTIFY channel and calls onEvent
// for each event. It reconnects with backoff when the connection drops so a
// transient database restart does not permanently split realtime rooms.
func Listen(ctx context.Context, dsn, channel string, onEvent func(Envelope)) error {
	if dsn == "" || channel == "" {
		return errors.New("realtime: listen requires a DSN and channel")
	}
	config, err := pgx.ParseConfig(dsn)
	if err != nil {
		return fmt.Errorf("realtime: parse database config: %w", err)
	}
	conn, err := pgx.ConnectConfig(ctx, config)
	if err != nil {
		return fmt.Errorf("realtime: connect: %w", err)
	}
	defer conn.Close(context.Background())

	listenSQL := "LISTEN " + pgx.Identifier{channel}.Sanitize()
	if _, err = conn.Exec(ctx, listenSQL); err != nil {
		return fmt.Errorf("realtime: listen: %w", err)
	}
	log.Printf("realtime: listening on Postgres channel %q", channel)

	for {
		notification, waitErr := conn.WaitForNotification(ctx)
		if waitErr != nil {
			if ctx.Err() != nil {
				return nil
			}
			return fmt.Errorf("realtime: wait for notification: %w", waitErr)
		}
		envelope, decodeErr := DecodeEnvelope([]byte(notification.Payload))
		if decodeErr != nil {
			log.Printf("realtime: ignoring malformed notification: %v", decodeErr)
			continue
		}
		onEvent(envelope)
	}
}

// ServeListener restarts Listen after connection failures until the context is
// cancelled. Call it in a goroutine from service startup.
func ServeListener(ctx context.Context, dsn, channel string, onEvent func(Envelope)) {
	delay := time.Second
	for ctx.Err() == nil {
		err := Listen(ctx, dsn, channel, onEvent)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			log.Printf("realtime: listener stopped (%v); retrying in %s", err, delay)
			select {
			case <-ctx.Done():
				return
			case <-time.After(delay):
			}
		}
		delay = time.Second
	}
}
