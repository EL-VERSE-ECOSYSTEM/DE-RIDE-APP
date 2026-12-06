package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"testing"
	"time"
)

func TestValidHardwareGPSSignature(t *testing.T) {
	const secret = "0123456789abcdef0123456789abcdef"
	body := []byte(`{"imei":"123456789012345","lat":6.52,"lng":3.37}`)
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write(body)
	signature := hex.EncodeToString(mac.Sum(nil))
	tests := []struct {
		name      string
		body      []byte
		signature string
		want      bool
	}{
		{name: "valid hex", body: body, signature: signature, want: true},
		{name: "valid prefixed hex", body: body, signature: "sha256=" + signature, want: true},
		{name: "tampered payload", body: []byte(`{"imei":"123456789012345","lat":6.53,"lng":3.37}`), signature: signature},
		{name: "malformed signature", body: body, signature: "not-hex"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := validHardwareGPSSignature(test.body, test.signature, secret); got != test.want {
				t.Fatalf("signature valid = %t, want %t", got, test.want)
			}
		})
	}
}

func TestValidHardwareGPSIMEI(t *testing.T) {
	tests := []struct {
		name string
		imei string
		want bool
	}{
		{name: "standard IMEI", imei: "123456789012345", want: true},
		{name: "short", imei: "1234567890123"},
		{name: "non-digit", imei: "12345678901234x"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := validHardwareGPSIMEI(test.imei); got != test.want {
				t.Fatalf("IMEI valid = %t, want %t", got, test.want)
			}
		})
	}
}

func TestHardwareGPSTimestampIsFresh(t *testing.T) {
	now := time.Date(2026, time.January, 1, 12, 0, 0, 0, time.UTC)
	tests := []struct {
		name      string
		timestamp time.Time
		want      bool
	}{
		{name: "current", timestamp: now, want: true},
		{name: "within freshness window", timestamp: now.Add(-5 * time.Minute), want: true},
		{name: "too old", timestamp: now.Add(-5*time.Minute - time.Second)},
		{name: "too far ahead", timestamp: now.Add(31 * time.Second)},
		{name: "missing", timestamp: time.Time{}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := hardwareGPSTimestampIsFresh(test.timestamp, now); got != test.want {
				t.Fatalf("timestamp fresh = %t, want %t", got, test.want)
			}
		})
	}
}

func TestValidGPSCoordinates(t *testing.T) {
	tests := []struct {
		name  string
		lat   float64
		lng   float64
		speed float64
		want  bool
	}{
		{name: "valid coordinates", lat: 6.52, lng: 3.37, speed: 40, want: true},
		{name: "boundary coordinates", lat: 90, lng: 180, speed: 0, want: true},
		{name: "latitude out of range", lat: 91, lng: 3.37, speed: 0},
		{name: "longitude out of range", lat: 6.52, lng: -181, speed: 0},
		{name: "speed out of range", lat: 6.52, lng: 3.37, speed: 181},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := validGPSCoordinates(test.lat, test.lng, test.speed); got != test.want {
				t.Fatalf("coordinates valid = %t, want %t", got, test.want)
			}
		})
	}
}
