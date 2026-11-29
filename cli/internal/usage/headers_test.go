package usage

import (
	"fmt"
	"net/http"
	"testing"
	"time"
)

var now = time.Date(2026, 10, 15, 12, 0, 0, 0, time.UTC)

func TestWeeklyFromHeaders(t *testing.T) {
	h := http.Header{}
	h.Set("anthropic-ratelimit-unified-7d-utilization", "0.61")
	h.Set("anthropic-ratelimit-unified-7d-reset", "1792130400")
	w, ok := WeeklyFromHeaders(h, now)
	if !ok || w.Used != 0.61 || w.ResetsAt.Unix() != 1792130400 || w.Rejected {
		t.Fatalf("weekly = %+v %v", w, ok)
	}
	h.Set("anthropic-ratelimit-unified-7d-status", "rejected")
	if w, _ := WeeklyFromHeaders(h, now); !w.Rejected {
		t.Fatal("a rejected weekly window must read as rejected")
	}
}

func TestThrottleHasNoUnifiedHeaders(t *testing.T) {
	if HasUnified(http.Header{"X-Should-Retry": {"true"}}) {
		t.Fatal("a throttle 429 carries no unified headers")
	}
	h := http.Header{}
	h.Set("anthropic-ratelimit-unified-status", "rejected")
	if !QuotaRefused(h) {
		t.Fatal("a usage refusal says rejected")
	}
}

func TestWeeklyFromEndpoint(t *testing.T) {
	body := []byte(`{"five_hour":{"utilization":12,"resets_at":"2026-10-15T15:00:00Z"},"seven_day":{"utilization":58,"resets_at":"2026-10-17T09:00:00Z"}}`)
	w, ok := WeeklyFromEndpoint(body, now)
	if !ok || w.Used != 0.58 || !w.ResetsAt.Equal(time.Date(2026, 10, 17, 9, 0, 0, 0, time.UTC)) {
		t.Fatalf("weekly = %+v %v", w, ok)
	}
}

func TestWeeklyFromCodexReadsTheWindowThatLastsAWeek(t *testing.T) {
	body := []byte(`{"plan_type":"pro","rate_limit":{"allowed":true,"limit_reached":false,"primary_window":{"used_percent":40,"limit_window_seconds":18000,"reset_at":1792000000},"secondary_window":{"used_percent":23,"limit_window_seconds":604800,"reset_at":1792130400}}}`)
	w, ok := WeeklyFromCodex(body, now)
	if !ok || w.Used != 0.23 || w.ResetsAt.Unix() != 1792130400 || w.Rejected {
		t.Fatalf("weekly = %+v %v", w, ok)
	}
	pro := []byte(`{"rate_limit":{"allowed":false,"limit_reached":true,"primary_window":{"used_percent":100,"limit_window_seconds":604800,"reset_at":1792130400},"secondary_window":null}}`)
	if w, ok := WeeklyFromCodex(pro, now); !ok || w.Used != 1 || !w.Rejected {
		t.Fatalf("a weekly primary window = %+v %v", w, ok)
	}
	if _, ok := WeeklyFromCodex([]byte(`{"rate_limit":{"primary_window":{"used_percent":40,"limit_window_seconds":18000}}}`), now); ok {
		t.Fatal("a five-hour window is not a weekly reading")
	}
}

// The cedar_ember blocks are shaped as Anthropic answered them on 2026-11-29.
const (
	weeklyGrant = `{"id":"full-reset-2611","label":"One full limit reset (November 2026)","resets_total":1,"resets_left":%d,"starts_at":"2026-11-10T21:30:00+00:00","ends_at":"2026-12-10T22:00:00+00:00","clears":["seven_day","seven_day_overage_included"],"paused":false,"usable_now":%t,"use_requires_limit":false,"type":"weekly","unavailable_reason":null,"gives_back_weekly":false}`
	fableGrant  = `{"id":"launch-2610-fable","label":"New model launch: one Fable reset","resets_total":1,"resets_left":1,"ends_at":"2027-03-09T07:59:00+00:00","clears":["seven_day_overage_included"],"paused":false,"usable_now":true,"type":"full","gives_back_weekly":true}`
)

func TestResetFromEndpointOffersTheGrantThatRefillsTheWeek(t *testing.T) {
	body := fmt.Sprintf(`{"seven_day":{"utilization":100},"cedar_ember":{"eligible":true,"at_limit":true,"grants":[%s,%s],"next_grant_id":"full-reset-2611"}}`, fmt.Sprintf(weeklyGrant, 1, true), fableGrant)
	r, ok := ResetFromEndpoint([]byte(body))
	want := Reset{Grant: "full-reset-2611", Label: "One full limit reset (November 2026)", Left: 1, Expires: time.Date(2026, 12, 10, 22, 0, 0, 0, time.UTC)}
	if !ok || r != want {
		t.Fatalf("reset = %+v %v, want %+v", r, ok, want)
	}
	unusable := fmt.Sprintf(`{"cedar_ember":{"eligible":true,"at_limit":false,"grants":[%s,%s]}}`, fmt.Sprintf(weeklyGrant, 1, false), fableGrant)
	if r, ok := ResetFromEndpoint([]byte(unusable)); !ok || r != want {
		t.Fatalf("reset = %+v %v, want %+v: a banked reset shows while Anthropic won't let it be used yet", r, ok, want)
	}
	spent := fmt.Sprintf(`{"cedar_ember":{"eligible":true,"grants":[%s,%s],"next_grant_id":"launch-2610-fable"}}`, fmt.Sprintf(weeklyGrant, 0, false), fableGrant)
	if r, ok := ResetFromEndpoint([]byte(spent)); ok {
		t.Fatalf("reset = %+v, want none: the weekly reset is spent and a Fable reset leaves the week as it is", r)
	}
	if r, ok := ResetFromEndpoint([]byte(`{"cedar_ember":{"eligible":false,"ineligible_reason":"cli_version","grants":[]}}`)); ok {
		t.Fatalf("reset = %+v, want none for an account Anthropic offers no reset", r)
	}
}

func TestPlanFromProfile(t *testing.T) {
	if got := PlanFromProfile([]byte(`{"organization":{"rate_limit_tier":"default_claude_max_20x"}}`)); got != "default_claude_max_20x" {
		t.Fatalf("plan = %q", got)
	}
}
