package realtime

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestEncodeDecodeEnvelope(t *testing.T) {
	payload := map[string]any{"event": "chat:message", "id": "abc", "n": 3}
	raw, err := EncodeEnvelope("trip:123", payload)
	if err != nil {
		t.Fatalf("EncodeEnvelope: %v", err)
	}
	envelope, err := DecodeEnvelope(raw)
	if err != nil {
		t.Fatalf("DecodeEnvelope: %v", err)
	}
	if envelope.Room != "trip:123" {
		t.Fatalf("room = %q, want trip:123", envelope.Room)
	}
	var got map[string]any
	if err := json.Unmarshal(envelope.Payload, &got); err != nil {
		t.Fatalf("payload is not JSON: %v", err)
	}
	if got["event"] != "chat:message" || got["n"] != float64(3) {
		t.Fatalf("unexpected payload: %v", got)
	}
}

func TestEncodeEnvelopeRejectsOversizedPayloads(t *testing.T) {
	_, err := EncodeEnvelope("trip:1", map[string]string{"content": strings.Repeat("a", maxNotifyBytes)})
	if err == nil {
		t.Fatal("expected an error for a payload larger than pg_notify allows")
	}
}

func TestDecodeEnvelopeRejectsIncompletePayloads(t *testing.T) {
	for _, raw := range []string{"not json", `{"room":""}`, `{"room":"trip:1"}`} {
		if _, err := DecodeEnvelope([]byte(raw)); err == nil {
			t.Fatalf("expected error for %q", raw)
		}
	}
}
