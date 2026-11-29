package onchain

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestEventsHTTPEmptyArray(t *testing.T) {
	for _, tc := range []struct {
		name   string
		events []Event
	}{
		{name: "no events"},
		{name: "other coin", events: []Event{{Coin: "ETH", Value: 60000}}},
		{name: "below threshold", events: []Event{{Coin: "BTC", Value: 49999}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := &Scanner{events: tc.events}
			w := httptest.NewRecorder()
			s.Handler(nil).ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/onchain/events?coin=BTC&min=50000&n=80", nil))
			if got := strings.TrimSpace(w.Body.String()); w.Code != http.StatusOK || got != "[]" {
				t.Fatalf("got HTTP %d %q, want HTTP 200 []", w.Code, got)
			}
		})
	}
}
