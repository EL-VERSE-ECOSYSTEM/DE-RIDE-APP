package main

import (
	"regexp"
	"testing"
)

func TestRiderOrderPayloadHash(t *testing.T) {
	tests := []struct {
		name          string
		paymentMethod string
		pickup        string
		wantMatch     bool
	}{
		{name: "same request", paymentMethod: "PAYSTACK", pickup: "Park gate", wantMatch: true},
		{name: "different method", paymentMethod: "WALLET", pickup: "Park gate"},
		{name: "different pickup", paymentMethod: "PAYSTACK", pickup: "Bus terminal"},
	}
	base := riderOrderPayloadHash("RIDE", "Park gate", "Airport", "", "", 2500, "PAYSTACK")
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got := riderOrderPayloadHash("RIDE", test.pickup, "Airport", "", "", 2500, test.paymentMethod)
			if (got == base) != test.wantMatch {
				t.Fatalf("hash equality = %t, want %t", got == base, test.wantMatch)
			}
		})
	}
}

func TestRiderOrderReceiverOTP(t *testing.T) {
	t.Setenv("RIDER_OTP_SECRET", "0123456789abcdef0123456789abcdef")
	otp, err := riderOrderReceiverOTP("order-123")
	if err != nil {
		t.Fatalf("riderOrderReceiverOTP() error = %v", err)
	}
	if matched, _ := regexp.MatchString(`^[0-9]{6}$`, otp); !matched {
		t.Fatalf("OTP %q must contain exactly six digits", otp)
	}
	retry, err := riderOrderReceiverOTP("order-123")
	if err != nil || retry != otp {
		t.Fatalf("retry OTP = %q, %v; want stable code %q", retry, err, otp)
	}
}

func TestRiderOrderReceiverOTPRequiresConfiguredSecret(t *testing.T) {
	t.Setenv("RIDER_OTP_SECRET", "short")
	if _, err := riderOrderReceiverOTP("order-123"); err == nil {
		t.Fatal("riderOrderReceiverOTP() accepted a short secret")
	}
}
