package route

import (
	"math"
	"time"

	"github.com/heyJordanParker/oneclaude/cli/internal/model"
)

// NearlyEmpty is the share of its week an account has used once it is
// nearly empty.
const NearlyEmpty = 0.95

// endsSoon is how close to its reset an account's quota counts as about to
// be lost: draining a nearly empty account takes a few hours, and quota left
// at a reset is gone.
const endsSoon = 6 * time.Hour

// Candidate is one account the proxy offers for a request. LoginFails is
// whether Anthropic turns its login away, signed out or refused.
type Candidate struct {
	ID         string
	Weekly     model.Weekly
	Known      bool
	LoginFails bool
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

// Best returns the candidate with room that goes first, or the
// highest-scoring one overall when none has room. A primary agent is never
// refused. A nearly empty account with room goes first while an account
// with room is not nearly empty, else the highest score.
func Best(cands []Candidate, now time.Time, limitsOn bool) (Candidate, bool) {
	var room []Candidate
	for _, c := range cands {
		if c.Room(limitsOn, now) {
			room = append(room, c)
		}
	}
	if len(room) == 0 {
		return highest(cands, now)
	}
	if drain, ok := draining(room, now); ok {
		return drain, true
	}
	return highest(room, now)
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

// draining is the nearly empty account that takes new conversations until
// its week is spent: the most used one, and of those the soonest reset, so
// one account at a time reaches 100%, where a reset gives back its whole
// week. Its few percent cost the other accounts little, so it drains only
// while some account with room is not nearly empty, and none whose week ends
// within endsSoon with quota left, which goes first, as that quota is lost
// at its reset. While every account is nearly empty, they share by score, so
// the pool keeps every account's agents.
func draining(room []Candidate, now time.Time) (Candidate, bool) {
	var drain Candidate
	found, others := false, false
	for _, c := range room {
		w, _ := c.Weekly.Now(now)
		if !c.Known || w.Used < NearlyEmpty {
			if c.Known && !w.ResetsAt.IsZero() && w.ResetsAt.Sub(now) <= endsSoon {
				return Candidate{}, false
			}
			others = true
			continue
		}
		if !found || fuller(w, drain, now) {
			drain, found = c, true
		}
	}
	return drain, found && others
}

// fuller reports whether the week w is further along than drain's: more of
// it used, or as much used and a sooner reset.
func fuller(w model.Weekly, drain Candidate, now time.Time) bool {
	d, _ := drain.Weekly.Now(now)
	if w.Used != d.Used {
		return w.Used > d.Used
	}
	return w.ResetsAt.Before(d.ResetsAt)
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
