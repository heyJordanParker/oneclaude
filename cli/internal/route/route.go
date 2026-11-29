package route

import (
	"math"
	"time"

	"github.com/heyJordanParker/oneclaude/cli/internal/model"
)

// NearlyEmpty is the share of its week an account has used once it is
// nearly empty.
const NearlyEmpty = 0.95

// Candidate is one account the proxy offers for a request. LoginFails is
// whether Anthropic turns its login away, signed out or refused, and Reset
// whether it holds a reset that refills its week.
type Candidate struct {
	ID         string
	Weekly     model.Weekly
	Known      bool
	LoginFails bool
	Reset      bool
	Agents     int
	Limit      int
}

// Room reports whether a new agent may go here: Anthropic takes its login,
// the week isn't spent and, with limits on, the account is under its limit.
func (c Candidate) Room(limitsOn bool, now time.Time) bool {
	if c.LoginFails {
		return false
	}
	if w, _ := c.Weekly.Now(now); c.Known && w.Spent() {
		return false
	}
	return !limitsOn || c.Agents < c.Limit
}

// Score ranks an account by weekly quota left per hour until it resets, so an
// account close to its reset with quota left goes first. An account with no
// reading yet scores as a full week left over a full week, and one whose
// login fails below every other.
func Score(c Candidate, now time.Time) float64 {
	w, _ := c.Weekly.Now(now)
	if c.LoginFails {
		return -2
	}
	if !c.Known {
		return 1 / model.Week.Hours()
	}
	if w.Spent() {
		return -1
	}
	hours := math.Max(w.ResetsAt.Sub(now).Hours(), 1)
	if w.ResetsAt.IsZero() {
		hours = model.Week.Hours()
	}
	return (1 - w.Used) / hours
}

// Best returns the candidate with room a new conversation goes to, or the
// highest-scoring one overall when none has room, so a primary agent is never
// refused. As Envoy's weighted least request balancer does, it picks the
// fewest agents per weight, so agents split in proportion to what each
// account can spend and no account takes them all.
func Best(cands []Candidate, now time.Time, limitsOn bool) (Candidate, bool) {
	var room []Candidate
	top := 0.0
	for _, c := range cands {
		if c.Room(limitsOn, now) {
			room = append(room, c)
			top = math.Max(top, Score(c, now))
		}
	}
	if len(room) == 0 {
		return highest(cands, now)
	}
	best, load := room[0], math.Inf(1)
	for _, c := range room {
		if l := float64(c.Agents+1) / weight(c, top, now); l < load {
			best, load = c, l
		}
	}
	return best, true
}

// weight is an account's Score, except that a nearly empty account holding a
// reset weighs as much as the top account, so it takes a top share of new
// agents and reaches 100%, where its reset gives back a whole week.
func weight(c Candidate, top float64, now time.Time) float64 {
	if w, _ := c.Weekly.Now(now); c.Reset && c.Known && w.Used >= NearlyEmpty {
		return top
	}
	return Score(c, now)
}

func highest(cands []Candidate, now time.Time) (Candidate, bool) {
	var best Candidate
	found := false
	for _, c := range cands {
		if !found || Score(c, now) > Score(best, now) {
			best, found = c, true
		}
	}
	return best, found
}

// AllFull reports whether there is a candidate whose login works, and none
// of them has room.
func AllFull(cands []Candidate, limitsOn bool, now time.Time) bool {
	if !limitsOn {
		return false
	}
	full := false
	for _, c := range cands {
		if c.LoginFails {
			continue
		}
		if c.Room(true, now) {
			return false
		}
		full = true
	}
	return full
}
