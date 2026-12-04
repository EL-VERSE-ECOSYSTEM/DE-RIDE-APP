package finance

import "testing"

func TestPaystackFee(t *testing.T) {
	cases := []struct {
		amount int64 // kobo
		want   int64 // kobo
	}{
		{0, 0},
		{100000, 1500},      // ₦1,000: 1.5%, ₦100 fixed fee waived
		{249900, 3748},      // just below ₦2,500: fixed fee waived
		{250000, 13750},     // ₦2,500: 1.5% + ₦100
		{10000000, 160000},  // ₦100,000: 1.5% + ₦100
		{500000000, 200000}, // ₦5,000,000: capped at ₦2,000
	}
	for _, test := range cases {
		if got := PaystackFee(test.amount); got != test.want {
			t.Fatalf("PaystackFee(%d) = %d, want %d", test.amount, got, test.want)
		}
	}
}

func TestCheckout(t *testing.T) {
	total, platform, paystack := Checkout(250000, false)
	if platform != 20 || paystack != 13750 || total != 263770 {
		t.Fatalf("Checkout() = (%d, %d, %d)", total, platform, paystack)
	}
	total, platform, paystack = Checkout(250000, true)
	if platform != 0 || paystack != 13750 || total != 263750 {
		t.Fatalf("waived Checkout() = (%d, %d, %d)", total, platform, paystack)
	}
}
