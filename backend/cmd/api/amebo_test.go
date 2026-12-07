package main

import (
	"io"
	"mime"
	"mime/multipart"
	"testing"
)

func TestAmeboServiceBaseURL(t *testing.T) {
	tests := []struct {
		name        string
		ameboBase   string
		aiService   string
		wantBaseURL string
	}{
		{name: "uses AI service origin", aiService: " https://ai.example.test/ ", wantBaseURL: "https://ai.example.test"},
		{name: "accepts AI API prefix", aiService: "https://ai.example.test/ai/v1/", wantBaseURL: "https://ai.example.test"},
		{name: "explicit Amebo URL takes precedence", ameboBase: "https://amebo.example.test/ai/v1", aiService: "https://ignored.example.test", wantBaseURL: "https://amebo.example.test"},
		{name: "missing service URL stays empty", wantBaseURL: ""},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Setenv("AMEBO_BASE_URL", tt.ameboBase)
			t.Setenv("AI_SERVICE_URL", tt.aiService)
			if got := ameboServiceBaseURL(); got != tt.wantBaseURL {
				t.Fatalf("ameboServiceBaseURL() = %q, want %q", got, tt.wantBaseURL)
			}
		})
	}
}

func TestAllocateAmeboTokens(t *testing.T) {
	tests := []struct {
		name               string
		free, purchased    int
		cost               int
		wantFree, wantPaid int
		wantEnough         bool
	}{
		{
			name:       "free tokens cover the full cost",
			free:       5,
			purchased:  3,
			cost:       2,
			wantFree:   2,
			wantPaid:   0,
			wantEnough: true,
		},
		{
			name:       "mixed balances consume free tokens first",
			free:       1,
			purchased:  4,
			cost:       2,
			wantFree:   1,
			wantPaid:   1,
			wantEnough: true,
		},
		{
			name:       "purchased tokens cover the cost",
			free:       0,
			purchased:  2,
			cost:       2,
			wantFree:   0,
			wantPaid:   2,
			wantEnough: true,
		},
		{
			name:       "insufficient combined balance",
			free:       1,
			purchased:  0,
			cost:       2,
			wantEnough: false,
		},
		{
			name:       "invalid cost",
			free:       5,
			purchased:  5,
			cost:       0,
			wantEnough: false,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			gotFree, gotPaid, gotEnough := allocateAmeboTokens(tt.free, tt.purchased, tt.cost)
			if gotFree != tt.wantFree || gotPaid != tt.wantPaid || gotEnough != tt.wantEnough {
				t.Fatalf("allocateAmeboTokens(%d, %d, %d) = (%d, %d, %t), want (%d, %d, %t)",
					tt.free, tt.purchased, tt.cost, gotFree, gotPaid, gotEnough,
					tt.wantFree, tt.wantPaid, tt.wantEnough)
			}
		})
	}
}

func TestAmeboAudioFormat(t *testing.T) {
	tests := []struct {
		name        string
		contentType string
		wantName    string
		wantType    string
		wantOK      bool
	}{
		{
			name:        "webm with opus codec",
			contentType: "audio/webm;codecs=opus",
			wantName:    "voice.webm",
			wantType:    "audio/webm",
			wantOK:      true,
		},
		{
			name:        "case-insensitive media type",
			contentType: "Audio/MP4",
			wantName:    "voice.mp4",
			wantType:    "audio/mp4",
			wantOK:      true,
		},
		{
			name:        "unsupported type",
			contentType: "text/html",
			wantOK:      false,
		},
		{
			name:        "malformed type",
			contentType: "audio/webm;codecs",
			wantOK:      false,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			gotName, gotType, ok := ameboAudioFormat(tt.contentType)
			if gotName != tt.wantName || gotType != tt.wantType || ok != tt.wantOK {
				t.Fatalf("ameboAudioFormat(%q) = (%q, %q, %t), want (%q, %q, %t)",
					tt.contentType, gotName, gotType, ok, tt.wantName, tt.wantType, tt.wantOK)
			}
		})
	}
}

func TestAmeboVoicePayloadPreservesAudioContentType(t *testing.T) {
	t.Parallel()

	payload, contentType, err := ameboVoicePayload([]byte("recorded audio"), "voice.webm", "audio/webm", "PCM", "driver", "mobile", "compact", "visible")
	if err != nil {
		t.Fatal(err)
	}
	_, params, err := mime.ParseMediaType(contentType)
	if err != nil {
		t.Fatal(err)
	}
	reader := multipart.NewReader(payload, params["boundary"])
	audio, err := reader.NextPart()
	if err != nil {
		t.Fatal(err)
	}
	if audio.FormName() != "audio" || audio.FileName() != "voice.webm" || audio.Header.Get("Content-Type") != "audio/webm" {
		t.Fatalf("audio part metadata = (%q, %q, %q), want audio, voice.webm, audio/webm",
			audio.FormName(), audio.FileName(), audio.Header.Get("Content-Type"))
	}
	audioBody, err := io.ReadAll(audio)
	if err != nil {
		t.Fatal(err)
	}
	if string(audioBody) != "recorded audio" {
		t.Fatalf("audio body = %q, want recorded audio", audioBody)
	}
	language, err := reader.NextPart()
	if err != nil {
		t.Fatal(err)
	}
	languageBody, err := io.ReadAll(language)
	if err != nil || string(languageBody) != "PCM" {
		t.Fatalf("language field = %q, err=%v, want PCM", languageBody, err)
	}
	persona, err := reader.NextPart()
	if err != nil {
		t.Fatal(err)
	}
	personaBody, err := io.ReadAll(persona)
	if err != nil || string(personaBody) != "driver" {
		t.Fatalf("persona field = %q, err=%v, want driver", personaBody, err)
	}
	device, err := reader.NextPart()
	if err != nil {
		t.Fatal(err)
	}
	deviceBody, err := io.ReadAll(device)
	if err != nil || string(deviceBody) != "mobile" {
		t.Fatalf("client device field = %q, err=%v, want mobile", deviceBody, err)
	}
	viewport, err := reader.NextPart()
	if err != nil {
		t.Fatal(err)
	}
	viewportBody, err := io.ReadAll(viewport)
	if err != nil || string(viewportBody) != "compact" {
		t.Fatalf("client viewport field = %q, err=%v, want compact", viewportBody, err)
	}
	windowState, err := reader.NextPart()
	if err != nil {
		t.Fatal(err)
	}
	windowStateBody, err := io.ReadAll(windowState)
	if err != nil || string(windowStateBody) != "visible" {
		t.Fatalf("client window field = %q, err=%v, want visible", windowStateBody, err)
	}
}

func TestClientHint(t *testing.T) {
	tests := []struct {
		name      string
		value     string
		allowed   []string
		wantValue string
	}{
		{name: "accepts normalized value", value: " MOBILE ", allowed: []string{"mobile", "tablet", "desktop"}, wantValue: "mobile"},
		{name: "rejects arbitrary value", value: "admin", allowed: []string{"mobile", "tablet", "desktop"}, wantValue: "unknown"},
		{name: "rejects missing value", allowed: []string{"compact", "regular", "wide"}, wantValue: "unknown"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			if got := clientHint(tt.value, tt.allowed...); got != tt.wantValue {
				t.Fatalf("clientHint() = %q, want %q", got, tt.wantValue)
			}
		})
	}
}
