package main

import (
	"reflect"
	"testing"
)

func TestCleanOriginList(t *testing.T) {
	got := cleanOriginList(" https://app.example.com , http://localhost:3000 , , ")
	want := []string{"https://app.example.com", "http://localhost:3000"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("cleanOriginList() = %v, want %v", got, want)
	}
}

func TestCleanOriginListEmpty(t *testing.T) {
	if got := cleanOriginList("  ,  "); len(got) != 0 {
		t.Fatalf("expected no origins, got %v", got)
	}
}

func TestTruncateForNotify(t *testing.T) {
	if got := truncateForNotify("abcdef", 10); got != "abcdef" {
		t.Fatalf("short string changed: %q", got)
	}
	got := truncateForNotify("abcdefghij", 5)
	if []rune(got)[4] != '…' {
		t.Fatalf("expected ellipsis at the limit, got %q", got)
	}
}
