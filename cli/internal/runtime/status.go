package runtime

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/heyJordanParker/oneclaude/cli/internal/model"
	"github.com/heyJordanParker/oneclaude/cli/internal/usage"
)

const (
	resourceDashboardPath = "/dashboard"
	resourceStatusPath    = "/status.json"
	resourceHistoryPath   = "/history.json"
	resourceUsagePath     = "/usage.json"
	routeStatus           = "/status"
	routeRetry            = "/retry"
	routeReset            = "/reset"
	routeSession          = "/session"
	historyWindow         = 7 * 24 * time.Hour
	daysKept              = 90
	dayLayout             = "2006-01-02"
)

//go:embed dashboard.html
var dashboardPage []byte

var dashboardPolicy = "default-src 'none'; script-src " + scriptHash(dashboardPage) + "; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"

// Status is the pool as the mod draws it. Log is the last 24 hours of events,
// newest last. Change counts the changes to the status, and BlocksChange the
// events that may have changed the proxy's blocks, so a reader asks for
// status.json?after=<change> and gets its answer at the next change, or once
// the longest wait passes. A plugin that quiesced sends no change, so a
// reader asks again after a pause, not at once, until the next version
// answers. AnswersWithinMS is when that answer reaches the reader at the
// latest, so a reader that hears nothing by then knows the pool is silent.
// ReadsBlocks marks the one answer per machine that names a new blocks
// change, so one session of that machine reads the blocks.
type Status struct {
	Version         string          `json:"version"`
	Now             time.Time       `json:"now"`
	Change          uint64          `json:"change,omitempty"`
	BlocksChange    uint64          `json:"blocks_change"`
	AnswersWithinMS int64           `json:"answers_within_ms"`
	ReadsBlocks     bool            `json:"reads_blocks,omitempty"`
	Pool            PoolStatus      `json:"pool"`
	Accounts        []AccountStatus `json:"accounts"`
	Codex           []CodexStatus   `json:"codex"`
	Log             []LogEntry      `json:"log"`
}

// longestWait is how long status.json?after=<change> waits at most for the
// next change, well under the 30 seconds Claude Code gives a mod's fetch.
// answerTrip is the time its answer takes back to the reader: status.json
// took 0.58 s and 0.87 s from another machine over Tailscale on 2026-11-03.
const (
	longestWait = 20 * time.Second
	answerTrip  = 5 * time.Second
)

// changes counts the changes to the status, and apart the events that may
// have changed the proxy's blocks. Both counts start at the load's time in
// microseconds, so a count a reader kept from an earlier load never matches
// this one's, and stay below 2^53, so the mod reads them exactly. next
// closes at each change and stopped when the plugin quiesces, which ends
// every wait. noting holds each reading of the status until it is counted,
// so the readings count in the order they were taken. readers is the last
// blocks change each machine was told to read.
type changes struct {
	noting  sync.Mutex
	mu      sync.Mutex
	status  uint64
	blocks  uint64
	content [sha256.Size]byte
	next    chan struct{}
	stopped chan struct{}
	longest time.Duration
	readers map[string]uint64
}

func newChanges(now time.Time) *changes {
	start := uint64(now.UnixMicro())
	return &changes{status: start, blocks: start, next: make(chan struct{}), stopped: make(chan struct{}), longest: longestWait, readers: map[string]uint64{}}
}

// readsBlocks is whether the asker reads the blocks of change: the first ask
// from its machine that names it does, and an ask that names no machine
// always does.
func (c *changes) readsBlocks(device string, change uint64) bool {
	if device == "" {
		return true
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.readers[device] == change {
		return false
	}
	c.readers[device] = change
	return true
}

func (c *changes) counts() (status, blocks uint64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.status, c.blocks
}

// note counts a change when content differs from the last one counted, and
// a change of the blocks when they may have changed.
func (c *changes) note(content [sha256.Size]byte, blocks bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if content == c.content && !blocks {
		return
	}
	c.content = content
	if blocks {
		c.blocks++
	}
	c.status++
	close(c.next)
	c.next = make(chan struct{})
}

// wait returns once the status's count is no longer after, once the longest
// wait passes, or once the plugin quiesces, as the proxy loads another
// version. A count that is not this load's returns at once.
func (c *changes) wait(after string) {
	c.mu.Lock()
	current, next, stopped := c.status, c.next, c.stopped
	c.mu.Unlock()
	if after != strconv.FormatUint(current, 10) {
		return
	}
	timer := time.NewTimer(c.longest)
	defer timer.Stop()
	select {
	case <-next:
	case <-stopped:
	case <-timer.C:
	}
}

// stop ends every wait as the plugin quiesces, and start lets waits run
// again once the proxy configures it.
func (c *changes) stop() {
	c.mu.Lock()
	defer c.mu.Unlock()
	select {
	case <-c.stopped:
	default:
		close(c.stopped)
	}
}

func (c *changes) start() {
	c.mu.Lock()
	defer c.mu.Unlock()
	select {
	case <-c.stopped:
		c.stopped = make(chan struct{})
	default:
	}
}

func (c *changes) isStopped() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	select {
	case <-c.stopped:
		return true
	default:
		return false
	}
}

// changed counts a change of the status when what it says differs from the
// last one counted, leaving out what only the clock moves, which every
// answer brings anyway, and a change of the blocks when they may have
// changed.
func (p *Plugin) changed(blocks bool) {
	p.changes.noting.Lock()
	defer p.changes.noting.Unlock()
	st := p.Status()
	st.Now, st.Change, st.BlocksChange, st.Pool.Even, st.Pool.Pace = time.Time{}, 0, 0, 0, nil
	for i := range st.Accounts {
		st.Accounts[i].ObservedAt = nil
	}
	encoded, _ := json.Marshal(st)
	p.changes.note(sha256.Sum256(encoded), blocks)
}

type CodexStatus struct {
	AuthIndex string     `json:"auth_index,omitempty"`
	Name      string     `json:"name"`
	Known     bool       `json:"known"`
	Used      float64    `json:"used"`
	ResetsAt  *time.Time `json:"resets_at,omitempty"`
	Projected bool       `json:"projected"`
	Empty     bool       `json:"empty"`
}

// PoolStatus is the whole pool. Pace is how much faster than its quota lasts
// the pool spends now, 0 on pace, and absent while it can't be known.
// LimitReached is true while oneclaude refuses new subagents because every
// account reached the agent limit.
type PoolStatus struct {
	Used         float64    `json:"used"`
	Even         float64    `json:"even"`
	Pace         *float64   `json:"pace,omitempty"`
	NextRefill   *time.Time `json:"next_refill,omitempty"`
	RefillGain   float64    `json:"refill_gain"`
	Agents       int        `json:"agents"`
	Accounts     int        `json:"accounts"`
	Known        int        `json:"known"`
	LimitReached bool       `json:"limit_reached"`
}

// AccountStatus is one Claude account. AuthIndex is the proxy's id for it,
// which its management API names blocks by. SignedOut is whether Anthropic
// rejected its login (401), or the login the proxy couldn't renew ran out,
// and Refused Anthropic's reason when it refused it (403), each until it
// answers again. SignsOutAt is when a login the proxy couldn't renew runs
// out. ThrottledAt is the last throttle within the hour. Reset is the limit
// reset Anthropic offers the account that refills its week.
type AccountStatus struct {
	Name        string               `json:"name"`
	AuthIndex   string               `json:"auth_index,omitempty"`
	Plan        string               `json:"plan,omitempty"`
	Known       bool                 `json:"known"`
	Used        float64              `json:"used"`
	ResetsAt    *time.Time           `json:"resets_at,omitempty"`
	ObservedAt  *time.Time           `json:"observed_at,omitempty"`
	Projected   bool                 `json:"projected"`
	Empty       bool                 `json:"empty"`
	SignedOut   bool                 `json:"signed_out"`
	SignsOutAt  *time.Time           `json:"signs_out_at,omitempty"`
	Refused     string               `json:"refused,omitempty"`
	ThrottledAt *time.Time           `json:"throttled_at,omitempty"`
	Reset       *usage.Reset         `json:"reset,omitempty"`
	Agents      map[model.Family]int `json:"agents"`
	Limits      map[model.Family]int `json:"limits"`
}

// History is each account's requests by the hour, and the log, for the last
// 7 days.
type History struct {
	Now      time.Time        `json:"now"`
	Accounts []AccountHistory `json:"accounts"`
	Log      []LogEntry       `json:"log"`
}

// dayKey is one hour's requests of a day for one account, by its hashed id,
// model, agent type, project and Claude Code session. account is empty for a
// request imported from a transcript. agent is "main" for a main session and
// empty for a subagent whose type Claude Code had not written down; project
// is empty likewise, and session for a request logged before oneclaude 0.13.15.
// project is the repository's name, or the folder's outside any, and folder the
// checkout's full path, so two checkouts with one name count apart.
type dayKey struct {
	day, account, model, agent, project, folder, session string
	hour                                                 int
}

// minuteKey is one checkout's requests in one minute, counted from Unix time.
type minuteKey struct {
	minute          int64
	project, folder string
}

// minutesFrom is the first minute the Usage table steps by: the start of
// yesterday.
func minutesFrom(now time.Time) time.Time {
	yesterday := now.In(time.Local).AddDate(0, 0, -1)
	return time.Date(yesterday.Year(), yesterday.Month(), yesterday.Day(), 0, 0, 0, 0, time.Local)
}

type dayUsage struct {
	tokens model.Tokens
	cost   model.Cost
}

type AccountHistory struct {
	Name      string        `json:"name"`
	AuthIndex string        `json:"auth_index,omitempty"`
	Hours     []HourHistory `json:"hours"`
}

type HourHistory struct {
	At       time.Time      `json:"at"`
	Requests int            `json:"requests"`
	Outcomes map[string]int `json:"outcomes"`
	Tokens   model.Tokens   `json:"tokens"`
}

// requestHistory holds the request log as History serves it: hours per
// account, and days per account, model, agent type, project and session, as
// the Usage table reads it: days, and each project's minutes since the start
// of yesterday, and as pace reads it: each account's spend by the minute.
type requestHistory struct {
	hours   map[string]map[int64]*HourHistory
	days    map[dayKey]*dayUsage
	minutes map[minuteKey]*dayUsage
	spend   map[string]*spendRing
}

func newRequestHistory() requestHistory {
	return requestHistory{hours: map[string]map[int64]*HourHistory{}, days: map[dayKey]*dayUsage{}, minutes: map[minuteKey]*dayUsage{}, spend: map[string]*spendRing{}}
}

// Pace weighs the quota the last paceNow of requests moves, from their list
// price and each account's quota per dollar over its last week and this one,
// against the quota each account has left until its reset. An account that
// moved no quota in those weeks takes the pool's quota per dollar.
const (
	paceNow     = 15 * time.Minute
	paceWeek    = 7 * 24 * time.Hour
	paceLearns  = 2 * paceWeek
	paceMinutes = int64(paceLearns / time.Minute)
)

// spendMinute is one account's requests in one minute: their list price,
// and the last weekly reading among them, taken at readAt.
type spendMinute struct {
	minute int64
	cost   float64
	used   float64
	readAt time.Time
}

// spendRing holds an account's last paceLearns by the minute, each minute in
// its own slot, which a newer minute takes over.
type spendRing [paceMinutes]spendMinute

func (r *spendRing) add(m spendMinute) {
	slot := &r[m.minute%paceMinutes]
	if slot.minute > m.minute {
		return
	}
	if slot.minute < m.minute {
		*slot = spendMinute{minute: m.minute}
	}
	slot.cost += m.cost
	if m.readAt.After(slot.readAt) {
		slot.used, slot.readAt = m.used, m.readAt
	}
}

func (r *spendRing) merge(other *spendRing) {
	for _, m := range other {
		if m.minute != 0 {
			r.add(m)
		}
	}
}

// spending is an account's spend at a moment: the list price of its last
// paceNow, and over its last week and this one the quota its requests moved
// and what they cost.
type spending struct {
	now, moved, paid float64
}

// weekSpend is one week of an account's minutes, counted from its lowest
// reading. A request that started before a reset carries the old week's
// reading into the new one, and a week the log holds only part of starts
// above 0, so the lowest reading is where the week's counted quota and
// dollars start.
type weekSpend struct {
	low, latest  float64
	read         bool
	cost, before float64
}

func (w *weekSpend) add(m spendMinute) {
	w.cost += m.cost
	if m.readAt.IsZero() {
		return
	}
	if !w.read || m.used < w.low {
		w.low, w.before = m.used, w.cost
	}
	w.latest, w.read = m.used, true
}

// count adds the week's quota moved, up to end, and the dollars spent after
// its lowest reading, as a reading counts the requests up to its own.
func (w weekSpend) count(s *spending, end float64) {
	if w.read && end > w.low {
		s.moved += end - w.low
		s.paid += w.cost - w.before
	}
}

// at is the account's spending at now, for its week that resets at resets
// and stands at used.
func (r *spendRing) at(now, resets time.Time, used float64) spending {
	var s spending
	last := now.Unix() / 60
	recent := last - int64(paceNow/time.Minute)
	thisWeek := resets.Add(-paceWeek).Unix() / 60
	lastWeek := resets.Add(-paceLearns).Unix() / 60
	var before, current weekSpend
	for minute := last - paceMinutes + 1; minute <= last; minute++ {
		m := r[minute%paceMinutes]
		if m.minute != minute {
			continue
		}
		if minute > recent {
			s.now += m.cost
		}
		switch {
		case minute >= thisWeek:
			current.add(m)
		case minute >= lastWeek:
			before.add(m)
		}
	}
	before.count(&s, before.latest)
	current.count(&s, used)
	return s
}

// paceShare is one account's part of the pool's pace: its spending, and the
// quota per hour it has left until its reset.
type paceShare struct {
	spending
	affordable float64
}

// poolPace is how much faster than its quota lasts the pool spends now, 0 on
// pace. It is unknown while no account has quota left, or one spends while no
// account moved quota in its last week or this one.
func poolPace(shares []paceShare) *float64 {
	var pool spending
	var affordable float64
	for _, s := range shares {
		pool.moved += s.moved
		pool.paid += s.paid
		affordable += s.affordable
	}
	if affordable <= 0 {
		return nil
	}
	var perHour float64
	for _, s := range shares {
		if s.now == 0 {
			continue
		}
		learned := s.spending
		if learned.moved <= 0 || learned.paid <= 0 {
			learned = pool
		}
		if learned.moved <= 0 || learned.paid <= 0 {
			return nil
		}
		perHour += s.now * learned.moved / learned.paid * float64(time.Hour/paceNow)
	}
	pace := perHour/affordable - 1
	return &pace
}

// Status is the pool as the mod draws it. Every account counts equally, and an
// account whose week reset since its last reading shows as projected.
func (p *Plugin) Status() Status {
	s := p.settings()
	now := p.now()
	active := p.agents.Active(now)
	change, blocksChange := p.changes.counts()
	st := Status{Version: p.opts.Version, Now: now, Change: change, BlocksChange: blocksChange, AnswersWithinMS: (p.changes.longest + answerTrip).Milliseconds(), Accounts: []AccountStatus{}, Codex: []CodexStatus{}, Log: []LogEntry{}}
	p.mu.Lock()
	accounts := make([]accountState, 0, len(p.accounts))
	spent := map[string]spending{}
	for _, a := range p.accounts {
		accounts = append(accounts, *a)
		if ring := p.history.spend[hashOf(p.salt, a.ID)]; ring != nil && a.known {
			w, _ := a.weekly.Now(now)
			spent[a.ID] = ring.at(now, w.ResetsAt, w.Used)
		}
	}
	for _, id := range slices.Sorted(maps.Keys(p.codex)) {
		c := p.codex[id]
		if c.disabled {
			continue
		}
		row := CodexStatus{AuthIndex: c.AuthIndex, Name: c.Name, Known: c.known}
		if c.known {
			w, projected := c.weekly.Now(now)
			row.Used, row.Projected, row.Empty = w.Used, projected, w.Spent()
			if !w.ResetsAt.IsZero() {
				resets := w.ResetsAt
				row.ResetsAt = &resets
			}
		}
		st.Codex = append(st.Codex, row)
	}
	for _, e := range p.events {
		if now.Sub(e.At) <= 24*time.Hour {
			st.Log = append(st.Log, e)
		}
	}
	st.Pool.LimitReached = now.Sub(p.refusedAt) < s.RetryAfter
	p.mu.Unlock()
	sort.Slice(accounts, func(i, j int) bool { return accounts[i].Name < accounts[j].Name })
	sort.SliceStable(st.Codex, func(i, j int) bool { return st.Codex[i].Name < st.Codex[j].Name })

	var used, even float64
	var shares []paceShare
	for _, a := range accounts {
		row := AccountStatus{Name: a.Name, AuthIndex: a.AuthIndex, Plan: a.Plan, Known: a.known, SignedOut: a.signedOut || a.cantRenew && !now.Before(a.expires), Refused: a.refused, Agents: map[model.Family]int{}, Limits: map[model.Family]int{}}
		if expires := a.expires; a.cantRenew && !row.SignedOut {
			row.SignsOutAt = &expires
		}
		if throttled := a.throttled; now.Sub(throttled) < time.Hour {
			row.ThrottledAt = &throttled
		}
		if reset := a.reset; reset.Grant != "" {
			row.Reset = &reset
		}
		for _, f := range model.Families {
			row.Limits[f] = p.book.Limit(s, a.Plan, f)
			if n := active[a.ID][f]; n > 0 {
				row.Agents[f] = n
				st.Pool.Agents += n
			}
		}
		if a.known {
			w, projected := a.weekly.Now(now)
			observed := a.weekly.ObservedAt
			row.Used, row.ObservedAt, row.Projected = w.Used, &observed, projected
			row.Empty = w.Spent()
			used += w.Used
			even += w.Elapsed(now)
			st.Pool.Known++
			if !w.ResetsAt.IsZero() {
				resets := w.ResetsAt
				row.ResetsAt = &resets
				if st.Pool.NextRefill == nil || resets.Before(*st.Pool.NextRefill) {
					st.Pool.NextRefill, st.Pool.RefillGain = &resets, w.Used
				}
				share := paceShare{spending: spent[a.ID]}
				if hours := resets.Sub(now).Hours(); hours > 0 && !row.Empty {
					share.affordable = (1 - w.Used) / hours
				}
				shares = append(shares, share)
			}
		}
		st.Accounts = append(st.Accounts, row)
	}
	st.Pool.Accounts = len(accounts)
	if st.Pool.Known > 0 {
		st.Pool.Used = used / float64(st.Pool.Known)
		st.Pool.Even = even / float64(st.Pool.Known)
		st.Pool.Pace = poolPace(shares)
		st.Pool.RefillGain /= float64(st.Pool.Known)
	}
	return st
}

func (p *Plugin) accountList() []model.Account {
	p.mu.Lock()
	defer p.mu.Unlock()
	accounts := make([]model.Account, 0, len(p.accounts))
	for _, a := range p.accounts {
		accounts = append(accounts, a.Account)
	}
	return accounts
}

// loggedAccounts are the accounts whose requests the log holds, by the hash it
// names each with. A Codex account's name says so, because a Claude account
// can have the same one.
func (p *Plugin) loggedAccounts() map[string]model.Account {
	logged := map[string]model.Account{}
	for _, a := range p.accountList() {
		logged[p.hash(a.ID)] = a
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	for id, c := range p.codex {
		logged[hashOf(p.salt, id)] = model.Account{ID: id, AuthIndex: c.AuthIndex, Name: c.Name + " (Codex)"}
	}
	return logged
}

func (p *Plugin) History() History {
	p.readRequestLog()
	now := p.now()
	cutoff := now.Add(-historyWindow).Truncate(time.Hour)
	rows := map[string]AccountHistory{}
	for account, a := range p.loggedAccounts() {
		rows[account] = AccountHistory{Name: a.Name, AuthIndex: a.AuthIndex, Hours: []HourHistory{}}
	}
	hist := History{Now: now, Accounts: make([]AccountHistory, 0, len(rows))}
	p.mu.Lock()
	hist.Log = append([]LogEntry{}, p.events...)
	for account, hours := range p.history.hours {
		row, ok := rows[account]
		if !ok {
			row = AccountHistory{Name: account, Hours: []HourHistory{}}
		}
		for _, h := range hours {
			if h.At.Before(cutoff) {
				continue
			}
			hour := *h
			hour.Outcomes = maps.Clone(h.Outcomes)
			row.Hours = append(row.Hours, hour)
		}
		rows[account] = row
	}
	p.mu.Unlock()
	for _, row := range rows {
		sort.Slice(row.Hours, func(i, j int) bool { return row.Hours[i].At.Before(row.Hours[j].At) })
		hist.Accounts = append(hist.Accounts, row)
	}
	sort.Slice(hist.Accounts, func(i, j int) bool { return hist.Accounts[i].Name < hist.Accounts[j].Name })
	return hist
}

// readRequestLog adds the lines earlier loads wrote to requests.jsonl, the
// last 90 days of them, once per load, after filling in the lines logged
// before oneclaude recorded their agent and project, and, once per data
// folder, importing the requests from before the log, or repairing the lines
// an earlier import wrote. load starts it in the
// background, so the first History waits for it only while it is still
// reading.
func (p *Plugin) readRequestLog() {
	p.historyMu.Lock()
	defer p.historyMu.Unlock()
	p.mu.Lock()
	read, dir, loadedAt, log, imported, repaired := p.historyRead, p.loadedDir, p.loadedAt, p.log, p.imported, p.repaired
	p.mu.Unlock()
	if read || dir == "" {
		return
	}
	stillLoaded := func() bool {
		p.mu.Lock()
		defer p.mu.Unlock()
		return p.loadedDir == dir && p.loadedAt.Equal(loadedAt)
	}
	path := filepath.Join(dir, "requests.jsonl")
	p.backfill(path, log, stillLoaded)
	if !imported && p.importTranscripts(path, log, loadedAt, stillLoaded) || imported && !repaired && p.repairImport(path, log, stillLoaded) {
		p.mu.Lock()
		if p.loadedDir == dir && p.loadedAt.Equal(loadedAt) {
			p.imported, p.repaired, p.dirty = true, true, true
		}
		p.mu.Unlock()
	}
	earlier := newRequestHistory()
	spendFrom := loadedAt.Add(-paceLearns)
	hoursFrom := loadedAt.Add(-historyWindow)
	daysFrom := loadedAt.AddDate(0, 0, -daysKept)
	minutesFrom := minutesFrom(loadedAt)
	learned := false
	learn := func() {
		learned = true
		p.mu.Lock()
		defer p.mu.Unlock()
		if p.loadedDir == dir && p.loadedAt.Equal(loadedAt) {
			for account, ring := range earlier.spend {
				p.history.ringOf(account).merge(ring)
			}
		}
	}
	current := true
	lines := 0
	_ = usage.ReadBack(path, func(raw []byte) bool {
		if lines++; lines%4096 == 0 {
			current = stillLoaded()
		}
		var line requestLine
		if json.Unmarshal(raw, &line) != nil {
			return current
		}
		if line.At.Before(daysFrom) {
			return false
		}
		if !learned && line.At.Before(spendFrom) {
			learn()
		}
		if line.At.Before(loadedAt) {
			earlier.add(line, !line.At.Before(hoursFrom), !line.At.Before(minutesFrom))
		}
		return current
	})
	if !learned {
		learn()
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.loadedDir != dir || !p.loadedAt.Equal(loadedAt) {
		return
	}
	for account, hours := range earlier.hours {
		for _, h := range hours {
			p.history.bucket(account, h.At).merge(h)
		}
	}
	for key, d := range earlier.days {
		p.history.day(key).merge(d)
	}
	for key, d := range earlier.minutes {
		p.history.minuteOf(key).merge(d)
	}
	p.historyRead = true
}

// add counts one request in its day, in its folder's minute when withMinute,
// and in its account's hour when withHour and it has an account.
func (h requestHistory) add(line requestLine, withHour, withMinute bool) {
	if withHour && line.Account != "" {
		h.bucket(line.Account, line.At.Truncate(time.Hour).UTC()).merge(&HourHistory{Requests: 1, Outcomes: map[string]int{line.Outcome: 1}, Tokens: line.Tokens})
	}
	agent, cache := line.Agent, model.FiveMinuteCache
	if !line.Subagent {
		agent, cache = "main", model.HourCache
	}
	modelID := model.ModelOf(line.Model, line.Family)
	cost := model.CostOf(modelID, line.Tokens, cache)
	at := line.At.In(time.Local)
	spent := &dayUsage{tokens: line.Tokens, cost: cost}
	h.day(dayKey{day: at.Format(dayLayout), hour: at.Hour(), account: line.Account, model: modelID, agent: agent, project: line.Project, folder: line.Folder, session: line.Session}).merge(spent)
	if withMinute {
		h.minuteOf(minuteKey{minute: line.At.Unix() / 60, project: line.Project, folder: line.Folder}).merge(spent)
	}
	if line.Account == "" {
		return
	}
	m := spendMinute{minute: line.At.Unix() / 60, cost: cost.Input + cost.Output + cost.CacheRead + cost.CacheWrite}
	if line.WeeklyAfter != nil {
		m.used, m.readAt = *line.WeeklyAfter, line.At
	}
	h.ringOf(line.Account).add(m)
}

func (h requestHistory) ringOf(account string) *spendRing {
	r := h.spend[account]
	if r == nil {
		r = &spendRing{}
		h.spend[account] = r
	}
	return r
}

func (h requestHistory) day(key dayKey) *dayUsage {
	d := h.days[key]
	if d == nil {
		d = &dayUsage{}
		h.days[key] = d
	}
	return d
}

func (h requestHistory) minuteOf(key minuteKey) *dayUsage {
	d := h.minutes[key]
	if d == nil {
		d = &dayUsage{}
		h.minutes[key] = d
	}
	return d
}

func (d *dayUsage) merge(other *dayUsage) {
	d.tokens.Add(other.tokens)
	d.cost.Add(other.cost)
}

func (h requestHistory) bucket(account string, at time.Time) *HourHistory {
	hours := h.hours[account]
	if hours == nil {
		hours = map[int64]*HourHistory{}
		h.hours[account] = hours
	}
	hour := hours[at.Unix()]
	if hour == nil {
		hour = &HourHistory{At: at, Outcomes: map[string]int{}}
		hours[at.Unix()] = hour
		for key, old := range hours {
			if at.Sub(old.At) > historyWindow {
				delete(hours, key)
			}
		}
	}
	return hour
}

func (h *HourHistory) merge(other *HourHistory) {
	h.Requests += other.Requests
	for outcome, n := range other.Outcomes {
		h.Outcomes[outcome] += n
	}
	h.Tokens.Add(other.Tokens)
}

func scriptHash(page []byte) string {
	_, rest, _ := bytes.Cut(page, []byte("<script>"))
	script, _, _ := bytes.Cut(rest, []byte("</script>"))
	sum := sha256.Sum256(script)
	return "'sha256-" + base64.StdEncoding.EncodeToString(sum[:]) + "'"
}

func (p *Plugin) managementRegister(payload []byte) ([]byte, error) {
	var req ManagementRegistrationRequest
	_ = json.Unmarshal(payload, &req)
	mgmt := strings.TrimRight(req.BasePath, "/")
	if mgmt == "" {
		mgmt = "/v0/management"
	}
	resource := strings.TrimRight(req.ResourceBasePath, "/")
	if resource == "" {
		resource = "/v0/resource/plugins/" + p.opts.Name
	}
	p.mu.Lock()
	p.mgmtBase, p.resourceBase = mgmt, resource
	p.mu.Unlock()
	return okEnvelope(ManagementRegistrationResponse{
		Routes: []ManagementRoute{
			{Method: http.MethodGet, Path: mgmt + "/plugins/" + p.opts.Name + routeStatus, Description: "The combined usage, pace, accounts and the last 24 hours of the log as JSON."},
			{Method: http.MethodPost, Path: mgmt + "/plugins/" + p.opts.Name + routeRetry, Description: "Clears every block the proxy holds on the account {auth_index}, asks Anthropic about it once, and logs it."},
			{Method: http.MethodPost, Path: mgmt + "/plugins/" + p.opts.Name + routeReset, Description: "Spends the limit reset Anthropic offers the account {auth_index}, which refills its week, and logs it."},
			{Method: http.MethodPost, Path: mgmt + "/plugins/" + p.opts.Name + routeSession, Description: "Keeps a Claude Code session's record from the oneclaude mod: {session, project, agents, filters}."},
		},
		Resources: []ResourceRoute{
			{Path: resource + resourceDashboardPath, Menu: "oneclaude", Description: "Your Claude accounts and the proxy"},
			{Path: resource + resourceStatusPath, Description: "The combined usage, pace, accounts and the last 24 hours of the log as JSON, for the oneclaude mod. With ?after={change} it answers at the next change, and with ?device={id} it marks the one answer per machine whose session reads the blocks of a blocks change."},
			{Path: resource + resourceHistoryPath, Description: "Each account's requests per hour and the log over the last 7 days as JSON, for the dashboard."},
			{Path: resource + resourceUsagePath, Description: "Usage at API list prices for ?period=quarter|month|week|yesterday|today by ?by=account|model|agent|project|time, sorted by ?units=cost|tokens, as JSON."},
		},
	})
}

func (p *Plugin) managementHandle(payload []byte) ([]byte, error) {
	var req ManagementRequest
	if err := json.Unmarshal(payload, &req); err != nil {
		return okEnvelope(jsonResponse(http.StatusBadRequest, map[string]string{"error": "undecodable request"}))
	}
	p.mu.Lock()
	mgmt, resource := p.mgmtBase, p.resourceBase
	p.mu.Unlock()
	switch {
	case req.Path == resource+resourceDashboardPath:
		return okEnvelope(ManagementResponse{
			StatusCode: http.StatusOK,
			Headers: http.Header{
				"Content-Type":            {"text/html; charset=utf-8"},
				"Cache-Control":           {"no-store"},
				"Content-Security-Policy": {dashboardPolicy},
				"X-Content-Type-Options":  {"nosniff"},
				"Referrer-Policy":         {"no-referrer"},
			},
			Body: dashboardPage,
		})
	case req.Path == resource+resourceStatusPath, req.Path == mgmt+"/plugins/"+p.opts.Name+routeStatus:
		if after := req.Query.Get("after"); after != "" {
			p.changes.wait(after)
		}
		st := p.Status()
		st.ReadsBlocks = p.changes.readsBlocks(req.Query.Get("device"), st.BlocksChange)
		if p.changes.isStopped() {
			st.Change = 0
		}
		return okEnvelope(jsonResponse(http.StatusOK, st))
	case req.Path == resource+resourceHistoryPath:
		return okEnvelope(jsonResponse(http.StatusOK, p.History()))
	case req.Path == resource+resourceUsagePath:
		return okEnvelope(jsonResponse(http.StatusOK, p.Usage(req.Query.Get("period"), req.Query.Get("by"), req.Query.Get("units"), req.Query.Get("project"))))
	case req.Path == mgmt+"/plugins/"+p.opts.Name+routeRetry && req.Method == http.MethodPost:
		return okEnvelope(p.retryRoute(req.Body))
	case req.Path == mgmt+"/plugins/"+p.opts.Name+routeReset && req.Method == http.MethodPost:
		return okEnvelope(p.resetRoute(req.Body))
	case req.Path == mgmt+"/plugins/"+p.opts.Name+routeSession && req.Method == http.MethodPost:
		return okEnvelope(p.sessionRoute(req.Body))
	default:
		return okEnvelope(jsonResponse(http.StatusNotFound, map[string]string{"error": "unknown path"}))
	}
}

// retryRoute retries the account the person picked: it clears every block the
// proxy holds on it, then asks Anthropic about it once, as a new login does,
// and answers once Anthropic did. A retry while one runs on that account
// answers at once, so pressing again never adds a request.
func (p *Plugin) retryRoute(body []byte) ManagementResponse {
	return p.act(body, routeRetry, func(a accountState) ManagementResponse {
		if err := p.unblock(a.AuthIndex); err != nil {
			return jsonResponse(http.StatusBadGateway, map[string]string{"error": err.Error()})
		}
		p.note(levelInfo, "oneclaude retried %s on request.", a.Name)
		p.changed(true)
		p.readNow([]reading{usageReading(a.ID, a.AuthIndex)}, p.now())
		return jsonResponse(http.StatusOK, map[string]string{"status": "ok"})
	})
}

// resetRoute spends the limit reset Anthropic offers the account the person
// picked, as Claude Code's /limit-reset does, then reads its usage at once,
// which shows its week back at 0 and so logs it and clears the proxy's
// blocks on it. A reset while one runs on that account answers at once, so
// pressing again never spends a second one.
func (p *Plugin) resetRoute(body []byte) ManagementResponse {
	return p.act(body, routeReset, func(a accountState) ManagementResponse {
		defer p.readNow([]reading{usageReading(a.ID, a.AuthIndex)}, p.now())
		if a.reset.Grant == "" {
			return jsonResponse(http.StatusConflict, map[string]string{"error": "Anthropic offers no reset for " + a.Name + " now."})
		}
		ctx, cancel := context.WithTimeout(context.Background(), fetchTimeout)
		defer cancel()
		cred, err := p.host.credential(ctx, a.AuthIndex)
		if err != nil || cred.OrganizationUUID == "" {
			return jsonResponse(http.StatusBadGateway, map[string]string{"error": "the login of " + a.Name + " names no organization to reset"})
		}
		claim, _ := json.Marshal(map[string]string{"program": resetProgram, "grant_id": a.reset.Grant, "request_id": randomID()})
		status, answer, err := p.host.fetch(ctx, http.MethodPost, fmt.Sprintf(resetURL, cred.OrganizationUUID), anthropicHeaders(cred), claim)
		if err != nil {
			return jsonResponse(http.StatusBadGateway, map[string]string{"error": "Anthropic did not answer: " + err.Error()})
		}
		var result struct {
			Result string `json:"result"`
			Reason string `json:"reason"`
		}
		if status != http.StatusOK || json.Unmarshal(answer, &result) != nil {
			return jsonResponse(http.StatusBadGateway, map[string]string{"error": fmt.Sprintf("Anthropic answered %d %s", status, http.StatusText(status))})
		}
		if result.Result != "reset" {
			return jsonResponse(http.StatusConflict, map[string]string{"error": "Anthropic did not reset " + a.Name + ": " + strings.ReplaceAll(strings.TrimSpace(result.Result+" "+result.Reason), "_", " ")})
		}
		p.note(levelInfo, "oneclaude used a reset on %s on request: %s.", a.Name, a.reset.Label)
		return jsonResponse(http.StatusOK, map[string]string{"status": "ok"})
	})
}

// act runs do for the account body names by its auth_index, unless the same
// action runs on it, which answers at once.
func (p *Plugin) act(body []byte, route string, do func(accountState) ManagementResponse) ManagementResponse {
	var req HostRoutingResetCooldownRequest
	if json.Unmarshal(body, &req) != nil || req.AuthIndex == "" {
		return jsonResponse(http.StatusBadRequest, map[string]string{"error": "auth_index is required"})
	}
	var account accountState
	p.mu.Lock()
	for _, a := range p.accounts {
		if a.AuthIndex == req.AuthIndex {
			account = *a
		}
	}
	key := route + account.ID
	running := p.acting[key]
	if account.ID != "" && !running {
		p.acting[key] = true
	}
	p.mu.Unlock()
	if account.ID == "" {
		return jsonResponse(http.StatusNotFound, map[string]string{"error": "no Claude account has that auth_index"})
	}
	if running {
		return jsonResponse(http.StatusOK, map[string]string{"status": "ok"})
	}
	defer func() {
		p.mu.Lock()
		delete(p.acting, key)
		p.mu.Unlock()
	}()
	return do(account)
}

// randomID is a fresh id for one claim, so Anthropic counts a claim it gets
// twice once.
func randomID() string {
	buf := make([]byte, 16)
	_, _ = rand.Read(buf)
	return hex.EncodeToString(buf)
}

func jsonResponse(status int, body any) ManagementResponse {
	encoded, err := json.Marshal(body)
	if err != nil {
		status, encoded = http.StatusInternalServerError, []byte(`{"error":"failed to encode response"}`)
	}
	return ManagementResponse{
		StatusCode: status,
		Headers: http.Header{
			"Content-Type":  {"application/json; charset=utf-8"},
			"Cache-Control": {"no-store"},
		},
		Body: encoded,
	}
}
