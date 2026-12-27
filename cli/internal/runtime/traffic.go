package runtime

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/heyJordanParker/oneclaude/cli/internal/limits"
	"github.com/heyJordanParker/oneclaude/cli/internal/model"
	"github.com/heyJordanParker/oneclaude/cli/internal/route"
	"github.com/heyJordanParker/oneclaude/cli/internal/session"
	"github.com/heyJordanParker/oneclaude/cli/internal/usage"
)

// The interceptor is the only hook that sees the request body and the client's
// headers, so it hands the agent's identity to the pick in these headers.
// headerPrefer names the account that holds the request's prompt or its cache
// key's group. headerGroup is the group and headerPrompts the prompt's
// fingerprints, which the pick records as held by the account it picks, so a
// fork sent a moment later already finds them.
const (
	headerKey     = "X-Oneclaude-Key"
	headerFamily  = "X-Oneclaude-Family"
	headerCached  = "X-Oneclaude-Cached"
	headerPrefer  = "X-Oneclaude-Prefer"
	headerGroup   = "X-Oneclaude-Group"
	headerPrompts = "X-Oneclaude-Prompts"
	// headerQuestion marks a request that offers no tools: one question
	// outside its agent's conversation, such as a mod's model.complete.
	headerQuestion = "X-Oneclaude-Question"
)

var bridgeHeaders = []string{headerKey, headerFamily, headerCached, headerPrefer, headerGroup, headerPrompts, headerQuestion}

const (
	claudeProvider = "claude"
	codexProvider  = "codex"
)

func (p *Plugin) interceptBefore(payload []byte) ([]byte, error) {
	var req RequestInterceptRequest
	if err := json.Unmarshal(payload, &req); err != nil {
		return okEnvelope(RequestInterceptResponse{ClearHeaders: bridgeHeaders})
	}
	modelID := req.RequestedModel
	if modelID == "" {
		modelID = req.Model
	}
	s := p.settings()
	if !s.Enabled {
		return okEnvelope(RequestInterceptResponse{ClearHeaders: bridgeHeaders})
	}
	id := session.FromRequest(req.Headers, req.Body)
	now := p.now()
	if !model.IsClaude(modelID) {
		p.await(req, request{id: id, at: now})
		return okEnvelope(RequestInterceptResponse{ClearHeaders: bridgeHeaders})
	}
	family := model.FamilyOf(modelID)
	key := id.Key()

	// A question goes to its agent's account, and never starts or ends a turn.
	question := asksOnly(req.Body)
	if id.Subagent() && s.LimitsOn && !question {
		if _, bound := p.agents.Bound(key, now, s.AffinityTTL); !bound && !p.agents.RecentlyFailed(key, now) {
			if full, limit := p.poolFull(s, family, now); full {
				return okEnvelope(p.refuse(s, family, limit, now))
			}
		}
	}

	var body []byte
	var group, cacheKey string
	var responses []Filter
	var answers chain
	headers := http.Header{}
	cleared := append(slices.Clone(bridgeHeaders), headerCacheKey)
	if filters := p.sessions.of(id.Session).Filters; len(filters) > 0 {
		c := p.chainOf(filters)
		out := p.filterRequest(req, c)
		if out.answer != nil {
			return okEnvelope(*out.answer)
		}
		if !bytes.Equal(out.body, req.Body) {
			body = out.body
		}
		headers, cleared = out.set, append(cleared, out.cleared...)
		if out.cacheKey != "" {
			cacheKey, group = out.cacheKey, "cache/"+out.cacheKey
		}
		responses, answers = out.responses, c
	}
	sent := body
	if sent == nil {
		sent = req.Body
	}
	turn := key
	if question {
		turn = ""
		headers.Set(headerQuestion, "1")
	}
	p.expectResponse(req.RequestID, turn, responses, answers, now)
	prompts, marked := prefixesOf(sent)
	own, _ := p.agents.Bound(key, now, s.AffinityTTL)
	if cached := p.caches.Holder(prompts, own, now, s.AffinityTTL); cached != "" {
		headers.Set(headerCached, cached)
	}
	if group != "" {
		headers.Set(headerGroup, group)
		if holder := p.caches.Holder([]string{group}, "", now, s.AffinityTTL); holder != "" {
			headers.Set(headerPrefer, holder)
		}
	}
	if len(marked) > 0 {
		headers.Set(headerPrompts, strings.Join(marked, " "))
	}

	p.await(req, request{id: id, key: turn, cacheKey: cacheKey, family: family, at: now})
	headers.Set(headerFamily, string(family))
	if key != "" {
		headers.Set(headerKey, key)
	}
	return okEnvelope(RequestInterceptResponse{ClearHeaders: cleared, Headers: headers, Body: body})
}

// await keeps who sent an intercepted request until its usage arrives.
func (p *Plugin) await(req RequestInterceptRequest, r request) {
	rid := requestKey(req.TraceID, req.RequestID)
	if rid == "" {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	p.requests[rid] = r
	if len(p.requests) > 20000 {
		for rid, old := range p.requests {
			if r.at.Sub(old.at) > 30*time.Minute {
				delete(p.requests, rid)
			}
		}
	}
}

// poolFull reports whether every known account is at its limit for family.
func (p *Plugin) poolFull(s model.Settings, family model.Family, now time.Time) (bool, int) {
	cands := p.candidates(nil, family, now)
	if len(cands) == 0 {
		return false, 0
	}
	return route.AllFull(cands, s.LimitsOn, now), cands[0].Limit
}

func (p *Plugin) refuse(s model.Settings, family model.Family, limit int, now time.Time) RequestInterceptResponse {
	minutes := int(s.RetryAfter.Round(time.Minute) / time.Minute)
	name := familyName(family)
	message := fmt.Sprintf("Every Claude account is at its %s limit of %d agents. Retry this subagent in %d minutes.", name, limit, minutes)
	body, _ := json.Marshal(map[string]any{
		"type":  "error",
		"error": map[string]string{"type": "rate_limit_error", "message": message},
	})
	p.mu.Lock()
	stalled := now.Sub(p.refusedAt) >= s.RetryAfter
	p.refusedAt = now
	p.mu.Unlock()
	if stalled {
		p.note(levelWarn, "oneclaude refused a new %s subagent: every account reached its limit of %d.", name, limit)
	}
	return RequestInterceptResponse{
		ClearHeaders: bridgeHeaders,
		Terminate:    true,
		StatusCode:   http.StatusTooManyRequests,
		ResponseHeaders: http.Header{
			"Content-Type":   {"application/json"},
			"Retry-After":    {fmt.Sprintf("%d", int(s.RetryAfter.Seconds()))},
			"X-Should-Retry": {"false"},
		},
		ResponseBody: body,
	}
}

// candidates describes accounts for family. With ids nil it describes every
// known account; otherwise the offered ones, in the order offered.
func (p *Plugin) candidates(ids []string, family model.Family, now time.Time) []route.Candidate {
	s := p.settings()
	active := p.agents.Active(now)
	p.mu.Lock()
	if ids == nil {
		for id := range p.accounts {
			ids = append(ids, id)
		}
	}
	type snap struct {
		plan       string
		weekly     model.Weekly
		known      bool
		loginFails bool
		reset      bool
	}
	snaps := make([]snap, len(ids))
	for i, id := range ids {
		if a, ok := p.accounts[id]; ok {
			snaps[i] = snap{plan: a.Plan, weekly: a.weekly, known: a.known, loginFails: a.loginFails(), reset: a.reset.Grant != ""}
		}
	}
	p.mu.Unlock()
	out := make([]route.Candidate, len(ids))
	for i, id := range ids {
		out[i] = route.Candidate{
			ID:         id,
			Weekly:     snaps[i].weekly,
			Known:      snaps[i].known,
			LoginFails: snaps[i].loginFails,
			Reset:      snaps[i].reset,
			Agents:     active[id][family],
			Limit:      p.book.Limit(s, snaps[i].plan, family),
		}
	}
	return out
}

func (p *Plugin) pickEnvelope(payload []byte) ([]byte, error) {
	var req SchedulerPickRequest
	if err := json.Unmarshal(payload, &req); err != nil {
		return okEnvelope(SchedulerPickResponse{Handled: false})
	}
	return okEnvelope(p.pick(req))
}

func (p *Plugin) pick(req SchedulerPickRequest) SchedulerPickResponse {
	s := p.settings()
	if !s.Enabled || !governs(req) {
		return SchedulerPickResponse{Handled: false}
	}
	var ids []string
	for _, c := range req.Candidates {
		if c.Provider == "" || c.Provider == claudeProvider {
			ids = append(ids, c.ID)
		}
	}
	if len(ids) == 0 {
		return SchedulerPickResponse{Handled: false}
	}
	headers := http.Header(req.Options.Headers)
	key := headers.Get(headerKey)
	family := model.Family(headers.Get(headerFamily))
	if family == "" {
		family = model.FamilyOf(req.Model)
	}
	now := p.now()
	p.remember(ids)

	cached, prefer := headers.Get(headerCached), headers.Get(headerPrefer)
	account, bound := p.agents.Bound(key, now, s.AffinityTTL)
	cands := p.candidates(ids, family, now)
	switch {
	case !bound || !contains(ids, account) || p.loginFailsOn(account):
		var ok bool
		if account, ok = place(cands, []string{cached, prefer}, now, s); !ok {
			return SchedulerPickResponse{Handled: false}
		}
		bound = false
	case cached != account && takes(cands, cached, now, s):
		account, bound = cached, false
	}
	if headers.Get(headerQuestion) == "" {
		p.agents.Start(key, account, family, now)
	}
	if group := headers.Get(headerGroup); group != "" && (!bound || prefer == "" || account == prefer) {
		p.caches.Hold(account, now, group)
	}
	p.caches.Hold(account, now, strings.Fields(headers.Get(headerPrompts))...)
	p.caches.Forget(now, s.AffinityTTL, cachesKept)
	p.host.spawn(func() { p.changed(false) })
	return SchedulerPickResponse{AuthID: account, Handled: true}
}

// asksOnly reports whether a request offers no tools, so it asks one question
// and runs no agent's turn: every turn of an agent offers its tools.
func asksOnly(body []byte) bool {
	var req struct {
		Tools    []json.RawMessage `json:"tools"`
		Messages []json.RawMessage `json:"messages"`
	}
	return json.Unmarshal(body, &req) == nil && len(req.Messages) > 0 && len(req.Tools) == 0
}

// place picks a new agent's account: the first of prefer that takes agents
// under its limit, as inference gateways send a request to the server that
// holds its cached prefix, else the account the shares pick.
func place(cands []route.Candidate, prefer []string, now time.Time, s model.Settings) (string, bool) {
	for _, id := range prefer {
		if takes(cands, id, now, s) {
			return id, true
		}
	}
	best, ok := route.Best(cands, now, s.LimitsOn)
	return best.ID, ok
}

// takes reports whether the account id is offered and has room.
func takes(cands []route.Candidate, id string, now time.Time, s model.Settings) bool {
	return slices.ContainsFunc(cands, func(c route.Candidate) bool { return c.ID == id && c.Room(s.LimitsOn, now) })
}

func governs(req SchedulerPickRequest) bool {
	if req.Provider == claudeProvider {
		return true
	}
	if req.Provider == "" {
		for _, provider := range req.Providers {
			if provider == claudeProvider {
				return model.IsClaude(req.Model)
			}
		}
	}
	return false
}

func (p *Plugin) loginFailsOn(id string) bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	a := p.accounts[id]
	return a != nil && a.loginFails()
}

// remember adds offered accounts the poller has not listed yet.
func (p *Plugin) remember(ids []string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, id := range ids {
		if _, ok := p.accounts[id]; !ok {
			p.accounts[id] = &accountState{Account: model.Account{ID: id, Name: accountName(HostAuthFileEntry{ID: id})}}
		}
	}
}

// requestKey ties a usage record to its intercepted request. The trace id is
// the client request's; the request id is per upstream attempt.
func requestKey(traceID, requestID string) string {
	if traceID != "" {
		return traceID
	}
	return requestID
}

func contains(ids []string, id string) bool {
	for _, x := range ids {
		if x == id {
			return true
		}
	}
	return false
}

// requestLine is one request in requests.jsonl. Session is the Claude Code
// session that sent it, CacheKey the cache key a filter gave it, Agent a
// subagent's type, Project the repository its session works in, the folder's
// name outside any, or the project a program outside Claude Code named, and
// Folder the full path of its checkout; each is empty when nothing named it.
type requestLine struct {
	At             time.Time    `json:"at"`
	Session        string       `json:"session,omitempty"`
	CacheKey       string       `json:"cache_key,omitempty"`
	Plan           string       `json:"plan"`
	Model          string       `json:"model,omitempty"`
	Family         model.Family `json:"family"`
	Account        string       `json:"account"`
	Subagent       bool         `json:"subagent"`
	Agent          string       `json:"agent,omitempty"`
	Project        string       `json:"project,omitempty"`
	Folder         string       `json:"folder,omitempty"`
	Agents         int          `json:"agents_on_account"`
	Outcome        string       `json:"outcome"`
	Status         int          `json:"status,omitempty"`
	RetryOfFailure bool         `json:"retry_of_failure"`
	LatencyMS      int64        `json:"latency_ms"`
	FirstTokenMS   int64        `json:"first_token_ms"`
	Tokens         model.Tokens `json:"tokens"`
	WeeklyAfter    *float64     `json:"weekly_after,omitempty"`
}

func (p *Plugin) usageEnvelope(payload []byte) ([]byte, error) {
	var rec UsageRecord
	if err := json.Unmarshal(payload, &rec); err == nil {
		p.observe(rec)
	}
	return okEnvelope(emptyResult)
}

func outcomeOf(rec UsageRecord) string {
	if !rec.Failed {
		return "ok"
	}
	switch status := rec.Failure.StatusCode; {
	case status == http.StatusTooManyRequests && usage.QuotaRefused(rec.ResponseHeaders):
		return "quota"
	case status == http.StatusTooManyRequests:
		return "throttled"
	case status == 529:
		return "overloaded"
	case status == statusClientClosed:
		return "cancelled"
	default:
		return "error"
	}
}

// statusClientClosed is the proxy's status for a request Claude Code dropped,
// as when you press Esc.
const statusClientClosed = 499

// falseBlock is how recently an account must have answered a model for a 404
// on it to be a block that can't be true.
const falseBlock = 24 * time.Hour

// unblock clears every block the proxy holds on an account.
func (p *Plugin) unblock(authIndex string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return p.host.invokeCtx(ctx, MethodHostRoutingResetCooldown, HostRoutingResetCooldownRequest{AuthIndex: authIndex}, nil)
}

// loginAnswered keeps what an answer from Anthropic says of an account's
// login, and logs each change: a 401 to the login on disk signs it out, a 403
// permission_error refuses it with Anthropic's reason, and a 200 accepts it
// again. A 401 that signs an account out moves any copy of Claude Code's
// login to Claude Code's token at once. It reports whether Anthropic turned
// the login away.
func (p *Plugin) loginAnswered(id string, status int, body []byte) bool {
	reason, refused := refusalOf(status, body)
	signedOut := status == http.StatusUnauthorized
	if !signedOut && !refused && status != http.StatusOK {
		return false
	}
	p.mu.Lock()
	a := p.accounts[id]
	if a == nil {
		p.mu.Unlock()
		return signedOut || refused
	}
	wasSignedOut, wasRefused, name := a.signedOut, a.refused, a.Name
	a.signedOut, a.refused, a.doubted = signedOut, reason, false
	p.mu.Unlock()
	switch {
	case signedOut && !wasSignedOut:
		p.note(levelWarn, "Anthropic rejected %s's login (401).", name)
		p.host.spawn(func() { p.followClaudeLogin(p.now()) })
	case refused && reason != wasRefused:
		p.note(levelWarn, "Anthropic refused %s's login (403): %s", name, reason)
	case !signedOut && !refused && (wasSignedOut || wasRefused != ""):
		p.note(levelInfo, "Anthropic accepted %s's login again.", name)
	}
	return signedOut || refused
}

// requestRejected doubts the login of an account Anthropic answered a
// request with 401. The proxy refreshes a login it holds a refresh token for
// and sends the request again, so the 401 signs nothing out. It moves any
// copy of Claude Code's login to Claude Code's token at once, and the login
// on disk is checked once the proxy is done: at once when its file changes,
// else at the next poll tick.
func (p *Plugin) requestRejected(id string) {
	p.mu.Lock()
	a := p.accounts[id]
	isNew := a != nil && !a.doubted
	if isNew {
		a.doubted = true
	}
	p.mu.Unlock()
	if isNew {
		p.host.spawn(func() { p.followClaudeLogin(p.now()) })
	}
}

// refusalOf is Anthropic's reason for a 403 that refuses a login, whose
// error is a permission_error, as "OAuth authentication is currently not
// allowed for this organization."
func refusalOf(status int, body []byte) (string, bool) {
	if status != http.StatusForbidden {
		return "", false
	}
	var answer struct {
		Error struct {
			Type    string `json:"type"`
			Message string `json:"message"`
		} `json:"error"`
	}
	if json.Unmarshal(body, &answer) != nil || answer.Error.Type != "permission_error" {
		return "", false
	}
	return cmp.Or(strings.TrimSpace(answer.Error.Message), "permission_error"), true
}

// unanswered reports whether a failure got no answer from Anthropic: status 0,
// or the 504 the proxy makes up when its own deadline passes, whose body is
// the Go error `context deadline exceeded`.
func unanswered(f UsageFailure) bool {
	if f.StatusCode == http.StatusGatewayTimeout {
		return strings.Contains(f.Body, "deadline exceeded")
	}
	return f.StatusCode == 0
}

// networkCause is, in plain words, why a request got no answer, from the Go
// error the proxy reports in its place, as `Post "https://api.anthropic.com/
// v1/messages": dial tcp: lookup api.anthropic.com on 127.0.0.53:53: read udp
// 127.0.0.1:50528->127.0.0.53:53: i/o timeout`.
func networkCause(err string) string {
	switch {
	case strings.Contains(err, "lookup "):
		_, host, _ := strings.Cut(err, "lookup ")
		host, _, _ = strings.Cut(host, " ")
		host = strings.TrimSuffix(host, ":")
		if strings.Contains(err, "timeout") {
			return "the DNS lookup of " + host + " timed out"
		}
		return "the DNS lookup of " + host + " failed"
	case strings.Contains(err, "connection refused"):
		return "the connection was refused"
	case strings.Contains(err, "connection reset"):
		return "the connection was reset"
	case strings.Contains(err, "network is unreachable"), strings.Contains(err, "no route to host"):
		return "the network is unreachable"
	case strings.Contains(err, "handshake") && strings.Contains(err, "timeout"):
		return "the TLS handshake timed out"
	case strings.Contains(err, "handshake"):
		return "the TLS handshake failed"
	case strings.Contains(err, "deadline exceeded"):
		return "the request timed out"
	case strings.Contains(err, "timeout"):
		return "the connection timed out"
	case strings.Contains(err, "remote error: tls: "):
		_, alert, _ := strings.Cut(err, "remote error: tls: ")
		return "the TLS connection failed (" + alert + ")"
	case strings.Contains(err, "EOF"), strings.Contains(err, "broken pipe"), strings.Contains(err, "use of closed network connection"):
		return "the connection dropped"
	}
	if _, after, found := strings.Cut(err, `": `); found {
		err = after
	}
	return cmp.Or(strings.TrimSpace(err), "no answer came")
}

// observe logs a request an account answered, and keeps what the answer says
// of the account when it is a Claude one.
func (p *Plugin) observe(rec UsageRecord) {
	if rec.AuthID == "" {
		return
	}
	switch rec.Provider {
	case claudeProvider:
		r, tracked := p.awaited(rec)
		p.observeClaude(rec, r, tracked)
	case codexProvider:
		r, _ := p.awaited(rec)
		d := rec.Detail
		p.logRequest(rec, r, requestLine{At: p.now(), Tokens: model.Tokens{
			// OpenAI counts the tokens read from and written to its cache as
			// input too, and Anthropic counts each apart.
			Input:      max(0, d.InputTokens-d.CacheReadTokens-d.CacheCreationTokens),
			Output:     d.OutputTokens,
			CacheRead:  d.CacheReadTokens,
			CacheWrite: d.CacheCreationTokens,
		}})
	}
}

// awaited is the intercepted request an answer belongs to.
func (p *Plugin) awaited(rec UsageRecord) (request, bool) {
	rid := requestKey(rec.TraceID, rec.RequestID)
	p.mu.Lock()
	defer p.mu.Unlock()
	r, tracked := p.requests[rid]
	// The proxy sends a failed request again, on another account too, under
	// the same trace id, so only an answer ends it.
	if !rec.Failed {
		delete(p.requests, rid)
	}
	return r, tracked
}

func (p *Plugin) observeClaude(rec UsageRecord, r request, tracked bool) {
	s := p.settings()
	now := p.now()
	family := r.family
	if family == "" {
		family = model.FamilyOf(rec.Model)
	}
	p.remember([]string{rec.AuthID})

	outcome := outcomeOf(rec)
	modelID := model.Canonical(rec.Model)
	weekly, haveWeekly := usage.WeeklyFromHeaders(rec.ResponseHeaders, now)
	p.mu.Lock()
	a := p.accounts[rec.AuthID]
	var before float64
	var wasReset bool
	if haveWeekly {
		before, wasReset = a.take(weekly, now)
		p.dirty = true
	}
	served, throttled, overloaded, notFound, failed, unreachable := a.served[modelID], a.throttled, a.overloaded, a.notFound, a.failed, p.unreachable
	limited := !a.throttled.Before(served) || !a.rejected.Before(served) || a.loginFails()
	// The proxy blocks an account after a request Anthropic failed, never one
	// Claude Code dropped, and lifts the block at its first answer after one,
	// so both may change the blocks.
	failedSince := func(at time.Time) bool { return !at.IsZero() && !at.Before(served) }
	defer p.changed(outcome != "ok" && outcome != "cancelled" || a.loginFails() || failedSince(throttled) || failedSince(a.rejected) || failedSince(overloaded) || failedSince(notFound) || failedSince(failed) || failedSince(unreachable))
	switch outcome {
	case "ok":
		if a.served == nil {
			a.served = map[string]time.Time{}
		}
		a.served[modelID] = now
		p.answeredAt(now)
	case "throttled":
		a.throttled = now
	case "quota":
		a.rejected = now
	case "overloaded":
		a.overloaded = now
	case "error":
		switch {
		case unanswered(rec.Failure):
			p.unreachable, p.answeringSince = now, time.Time{}
		case rec.Failure.StatusCode == http.StatusNotFound:
			a.notFound = now
		default:
			a.failed = now
		}
	}
	plan, name := a.Plan, a.Name
	p.mu.Unlock()
	if wasReset {
		p.host.spawn(func() { p.weekReset(name, rec.AuthIndex, before) })
	}
	status := rec.Failure.StatusCode
	if outcome == "ok" {
		status = http.StatusOK
	}
	login := status == http.StatusUnauthorized
	if login {
		p.requestRejected(rec.AuthID)
	} else {
		login = p.loginAnswered(rec.AuthID, status, []byte(rec.Failure.Body))
	}

	retry := false
	if key := r.key; tracked && key != "" {
		if outcome == "ok" {
			p.agents.Touch(key, rec.AuthID, family, now)
		} else {
			retry = p.agents.Failed(key, now)
		}
	}
	agents := p.agents.Active(now)[rec.AuthID][family]

	switch outcome {
	case "throttled":
		if now.Sub(throttled) >= episode {
			p.note(levelWarn, "Anthropic rate limited %s (429).", name)
		}
		before := p.book.Limit(s, plan, family)
		if p.book.Record(s, limits.Throttle{At: now, Plan: plan, Family: family, Account: rec.AuthID, Agents: agents}) {
			p.note(levelInfo, "oneclaude lowered the %s agent limit from %d to %d after Anthropic rate limited accounts below %d on 3 separate days.", familyName(family), before, p.book.Limit(s, plan, family), before)
		}
	case "overloaded":
		if now.Sub(overloaded) >= episode {
			p.note(levelWarn, "Anthropic returned 529 Overloaded to %s.", name)
		}
	case "error":
		if login {
			break
		}
		if unanswered(rec.Failure) {
			if now.Sub(unreachable) >= episode {
				p.note(levelWarn, "oneclaude couldn't reach Anthropic: %s.", networkCause(rec.Failure.Body))
			}
			break
		}
		if status != http.StatusNotFound {
			if now.Sub(failed) >= episode {
				p.note(levelWarn, "Anthropic returned %s to %s.", strings.TrimSpace(fmt.Sprintf("%d %s", status, http.StatusText(status))), name)
			}
			break
		}
		label := model.Label(modelID)
		fresh := now.Sub(notFound) >= episode
		if fresh {
			p.note(levelWarn, "Anthropic returned 404 Not Found for %s on %s.", label, name)
		}
		if now.Sub(served) < falseBlock && !limited && rec.AuthIndex != "" {
			p.host.spawn(func() {
				if p.unblock(rec.AuthIndex) != nil {
					return
				}
				if fresh {
					p.note(levelInfo, "oneclaude cleared the proxy's blocks on %s, set after a 404 for %s.", name, label)
				}
				p.changed(true)
			})
		}
	}

	line := requestLine{
		At:             now,
		CacheKey:       r.cacheKey,
		Plan:           plan,
		Family:         family,
		Agents:         agents,
		RetryOfFailure: retry,
		Tokens: model.Tokens{
			Input:      rec.Detail.InputTokens,
			Output:     rec.Detail.OutputTokens,
			CacheRead:  rec.Detail.CacheReadTokens,
			CacheWrite: rec.Detail.CacheCreationTokens,
		},
	}
	if haveWeekly {
		used := weekly.Used
		line.WeeklyAfter = &used
	}
	p.logRequest(rec, r, line)
}

// logRequest completes line with what every provider's answer says, and adds
// it to the request log and the usage counted from it.
func (p *Plugin) logRequest(rec UsageRecord, r request, line requestLine) {
	agentType, project, folder := p.placeOf(r.id.Session, r.id.Agent, r.id.Type)
	line.Session = r.id.Session
	line.Model = model.Canonical(rec.Model)
	line.Account = p.hash(rec.AuthID)
	line.Subagent = r.id.Subagent()
	line.Agent = agentType
	line.Project = cmp.Or(project, r.id.Project)
	line.Folder = folder
	line.Outcome = outcomeOf(rec)
	line.Status = rec.Failure.StatusCode
	line.LatencyMS = rec.Latency.Milliseconds()
	line.FirstTokenMS = rec.TTFT.Milliseconds()
	p.mu.Lock()
	p.history.add(line, true, true)
	log := p.log
	p.mu.Unlock()
	if log != nil {
		log.Append(line)
	}
}
