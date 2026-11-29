package route

import (
	"testing"
	"time"

	"github.com/heyJordanParker/oneclaude/cli/internal/model"
)

var now = time.Date(2026, 10, 15, 12, 0, 0, 0, time.UTC)

func account(id string, used float64, resetIn time.Duration, agents int) Candidate {
	return Candidate{ID: id, Known: true, Weekly: model.Weekly{Used: used, ResetsAt: now.Add(resetIn), ObservedAt: now}, Agents: agents, Limit: 19}
}

func TestBestPrefersQuotaLeftNearItsReset(t *testing.T) {
	soon := account("soon", 0.6, 20*time.Hour, 0)
	late := account("late", 0.4, 5*24*time.Hour, 0)
	got, _ := Best([]Candidate{late, soon}, now, true)
	if got.ID != "soon" {
		t.Fatalf("got %s, want soon: 40%% left over 20h beats 60%% left over 5 days", got.ID)
	}
}

func TestBestSkipsAFullAccount(t *testing.T) {
	soon := account("soon", 0.6, 20*time.Hour, 19)
	late := account("late", 0.4, 5*24*time.Hour, 3)
	got, _ := Best([]Candidate{soon, late}, now, true)
	if got.ID != "late" {
		t.Fatalf("got %s, want late: soon is at its limit", got.ID)
	}
}

func TestBestNeverRefusesWhenEveryAccountIsFull(t *testing.T) {
	soon := account("soon", 0.6, 20*time.Hour, 19)
	late := account("late", 0.4, 5*24*time.Hour, 25)
	got, ok := Best([]Candidate{soon, late}, now, true)
	if !ok || got.ID != "soon" {
		t.Fatalf("got %s %v, want soon: full pool still places on the best", got.ID, ok)
	}
	if !AllFull([]Candidate{soon, late}, true, now) {
		t.Fatal("AllFull = false, want true")
	}
}

func TestBestIgnoresLimitsWhenOff(t *testing.T) {
	soon := account("soon", 0.6, 20*time.Hour, 40)
	late := account("late", 0.4, 5*24*time.Hour, 0)
	if got, _ := Best([]Candidate{soon, late}, now, false); got.ID != "soon" {
		t.Fatalf("got %s, want soon with limits off", got.ID)
	}
	if AllFull([]Candidate{soon}, false, now) {
		t.Fatal("AllFull with limits off must be false")
	}
}

func TestAnEmptyWeekHasNoRoom(t *testing.T) {
	empty := account("empty", 1, 2*time.Hour, 0)
	other := account("other", 0.9, 6*24*time.Hour, 0)
	if got, _ := Best([]Candidate{empty, other}, now, true); got.ID != "other" {
		t.Fatalf("got %s, want other: empty's week is spent", got.ID)
	}
}

func TestAnAccountWhoseLoginFailsGoesLastAndFillsNoPool(t *testing.T) {
	refused := account("refused", 0.1, 20*time.Hour, 0)
	refused.LoginFails = true
	empty := account("empty", 1, 2*time.Hour, 0)
	if got, _ := Best([]Candidate{refused, empty}, now, true); got.ID != "empty" {
		t.Fatalf("got %s, want empty: Anthropic turns refused's login away", got.ID)
	}
	if AllFull([]Candidate{refused}, true, now) {
		t.Fatal("AllFull = true for a pool whose only account's login fails, want false, as no limit was reached")
	}
	if !AllFull([]Candidate{refused, account("full", 0.5, 20*time.Hour, 19)}, true, now) {
		t.Fatal("AllFull = false while every account whose login works is full, want true")
	}
}

func TestTheFullestNearlyEmptyAccountTakesNewConversationsUntilItsWeekIsSpent(t *testing.T) {
	behind := account("behind", 0.4, 2*24*time.Hour, 0)
	nearly := account("nearly", 0.96, 5*24*time.Hour, 0)
	fullest := account("fullest", 0.98, 4*24*time.Hour, 0)
	if got, _ := Best([]Candidate{behind, nearly, fullest}, now, true); got.ID != "fullest" {
		t.Fatalf("got %s, want fullest: it reaches 100%% first, where a reset gives back its whole week", got.ID)
	}
	spent := account("fullest", 1, 4*24*time.Hour, 0)
	if got, _ := Best([]Candidate{behind, nearly, spent}, now, true); got.ID != "nearly" {
		t.Fatalf("got %s, want nearly once fullest is spent", got.ID)
	}
	atLimit := account("fullest", 0.98, 4*24*time.Hour, 19)
	if got, _ := Best([]Candidate{behind, nearly, atLimit}, now, true); got.ID != "nearly" {
		t.Fatalf("got %s, want nearly while fullest is at its agent limit", got.ID)
	}
}

func TestNearlyEmptyAccountsShareByScoreWhenEveryAccountWithRoomIsNearlyEmpty(t *testing.T) {
	fullest := account("fullest", 0.99, 24*time.Hour, 0)
	soon := account("soon", 0.95, 2*time.Hour, 0)
	full := account("full", 0.3, 3*24*time.Hour, 19)
	if got, _ := Best([]Candidate{fullest, soon, full}, now, true); got.ID != "soon" {
		t.Fatalf("got %s, want soon: with every account with room nearly empty, they share by quota left per hour", got.ID)
	}
}

func TestAnAccountWhoseWeekEndsWithinHoursWithQuotaLeftGoesBeforeADrain(t *testing.T) {
	nearly := account("nearly", 0.97, 5*24*time.Hour, 0)
	ending := account("ending", 0.5, 3*time.Hour, 0)
	if got, _ := Best([]Candidate{nearly, ending}, now, true); got.ID != "ending" {
		t.Fatalf("got %s, want ending: its half week is lost at its reset in 3 hours", got.ID)
	}
	later := account("ending", 0.5, 7*time.Hour, 0)
	if got, _ := Best([]Candidate{nearly, later}, now, true); got.ID != "nearly" {
		t.Fatalf("got %s, want nearly while the other account's week has more than 6 hours to go", got.ID)
	}
}

func TestAWeekThatResetSinceItsReadingStartsOver(t *testing.T) {
	stale := Candidate{ID: "stale", Known: true, Weekly: model.Weekly{Used: 1, ResetsAt: now.Add(-time.Hour)}, Limit: 19}
	if !stale.Room(true, now) {
		t.Fatal("a reading from before the reset must not block the account")
	}
}
