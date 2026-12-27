package runtime

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/fsnotify/fsnotify"
	"github.com/heyJordanParker/oneclaude/cli/internal/model"
	"github.com/heyJordanParker/oneclaude/cli/internal/usage"
)

var testNow = time.Date(2026, 10, 15, 12, 0, 0, 0, time.UTC)

func newTestPlugin(t *testing.T, config string) *Plugin {
	t.Helper()
	return newClockedPlugin(t, config, func() time.Time { return testNow })
}

// testClock is a time the test moves on while the plugin's own goroutines
// read it.
func testClock() (now func() time.Time, set func(time.Time)) {
	var at atomic.Int64
	at.Store(testNow.UnixNano())
	return func() time.Time { return time.Unix(0, at.Load()).UTC() }, func(to time.Time) { at.Store(to.UnixNano()) }
}

func newClockedPlugin(t *testing.T, config string, now func() time.Time) *Plugin {
	t.Helper()
	p := New(Options{Name: "oneclaude", Version: "test", NoPoller: true, Now: now})
	payload, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte(config + "\ndata-dir: " + t.TempDir()), SchemaVersion: 1})
	if _, ok := p.Call(MethodPluginRegister, payload); !ok {
		t.Fatal("register failed")
	}
	t.Cleanup(p.Shutdown)
	return p
}

func call[T any](t *testing.T, p *Plugin, method string, req any) T {
	t.Helper()
	payload, _ := json.Marshal(req)
	raw, ok := p.Call(method, payload)
	if !ok {
		t.Fatalf("%s failed: %s", method, raw)
	}
	var out T
	if err := unwrapEnvelope(raw, &out); err != nil {
		t.Fatalf("%s: %v", method, err)
	}
	return out
}

func agentHeaders(session, agent string) http.Header {
	h := http.Header{}
	h.Set("X-Claude-Code-Session-Id", session)
	if agent != "" {
		h.Set("X-Claude-Code-Agent-Id", agent)
	}
	return h
}

// send runs one request the way the proxy does: intercept, pick, usage.
func send(t *testing.T, p *Plugin, rid, session, agent, model string, accounts []string, replyHeaders http.Header, status int) (string, RequestInterceptResponse) {
	t.Helper()
	return sendBody(t, p, rid, session, agent, model, nil, accounts, replyHeaders, status)
}

// question is a request that offers no tools, as a mod's model.complete sends.
const question = `{"model":"claude-haiku-5-5","messages":[{"role":"user","content":"Summarize this."}]}`

func sendBody(t *testing.T, p *Plugin, rid, session, agent, model string, body []byte, accounts []string, replyHeaders http.Header, status int) (string, RequestInterceptResponse) {
	t.Helper()
	in := call[RequestInterceptResponse](t, p, MethodRequestInterceptBefore, RequestInterceptRequest{RequestID: "client-" + rid, TraceID: rid, Model: model, Headers: agentHeaders(session, agent), Body: body})
	if in.Terminate {
		return "", in
	}
	var cands []SchedulerAuthCandidate
	for _, a := range accounts {
		cands = append(cands, SchedulerAuthCandidate{ID: a, Provider: "claude"})
	}
	pick := call[SchedulerPickResponse](t, p, MethodSchedulerPick, SchedulerPickRequest{Provider: "claude", Model: model, Options: SchedulerOptions{Headers: in.Headers}, Candidates: cands})
	if !pick.Handled {
		t.Fatalf("pick declined a Claude request")
	}
	rec := UsageRecord{RequestID: "attempt-" + rid, TraceID: rid, Provider: "claude", Model: model, AuthID: pick.AuthID, ResponseHeaders: replyHeaders}
	if status != http.StatusOK {
		rec.Failed, rec.Failure.StatusCode = true, status
	}
	call[struct{}](t, p, MethodUsageHandle, rec)
	return pick.AuthID, in
}

func weekly(used float64, resetIn time.Duration) http.Header {
	h := http.Header{}
	h.Set("anthropic-ratelimit-unified-7d-utilization", fmt.Sprintf("%.2f", used))
	h.Set("anthropic-ratelimit-unified-7d-reset", fmt.Sprintf("%d", testNow.Add(resetIn).Unix()))
	return h
}

const enabled = "enabled: true"

func TestAConversationStaysOnItsAccount(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	accounts := []string{"a@x.json", "b@x.json"}
	first, _ := send(t, p, "r1", "s1", "", "claude-opus-5-5", accounts, weekly(0.5, 48*time.Hour), 200)
	other := accounts[0]
	if first == other {
		other = accounts[1]
	}
	send(t, p, "r2", "s2", "", "claude-opus-5-5", []string{other}, weekly(0.1, 6*24*time.Hour), 200)
	for i := 0; i < 5; i++ {
		got, _ := send(t, p, fmt.Sprintf("r%d", i+3), "s1", "", "claude-opus-5-5", accounts, nil, 200)
		if got != first {
			t.Fatalf("turn %d went to %s, want %s", i, got, first)
		}
	}
}

func TestANewConversationGoesToTheAccountMostBehind(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	send(t, p, "r1", "s1", "", "claude-opus-5-5", []string{"soon"}, weekly(0.6, 20*time.Hour), 200)
	send(t, p, "r2", "s2", "", "claude-opus-5-5", []string{"late"}, weekly(0.4, 5*24*time.Hour), 200)
	got, _ := send(t, p, "r3", "s3", "", "claude-opus-5-5", []string{"late", "soon"}, nil, 200)
	if got != "soon" {
		t.Fatalf("new conversation went to %s, want soon", got)
	}
}

func TestAFinishedAgentLeavesItsPlaceAndKeepsItsAccount(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	accounts := []string{"a", "b"}
	answered := func(rid, agent, stopReason string) string {
		t.Helper()
		account, in := send(t, p, rid, "main", agent, "claude-fable-5", accounts, weekly(0.3, 72*time.Hour), 200)
		if in.Terminate {
			t.Fatalf("%s was refused", agent)
		}
		chunk(t, p, "client-"+rid, `data: {"type":"message_delta","delta":{"stop_reason":"`+stopReason+`"},"usage":{"output_tokens":3}}`)
		chunk(t, p, "client-"+rid, `data: {"type":"message_stop"}`)
		return account
	}
	home := map[string]string{}
	for i := range 12 {
		agent := fmt.Sprintf("finished%d", i)
		home[agent] = answered("f"+agent, agent, "end_turn")
	}
	if got := p.Status().Pool.Agents; got != 0 {
		t.Fatalf("%d agents run, want none after each ended its turn", got)
	}
	for i := range 12 {
		answered(fmt.Sprintf("w%d", i), fmt.Sprintf("working%d", i), "tool_use")
	}
	if got := p.Status().Pool.Agents; got != 12 {
		t.Fatalf("%d agents run, want the 12 that run a tool", got)
	}
	if _, in := send(t, p, "new", "main", "new", "claude-fable-5", accounts, nil, 200); !in.Terminate {
		t.Fatal("a new subagent started while 12 agents worked, the limit of both accounts")
	}
	if got := answered("again", "finished0", "tool_use"); got != home["finished0"] {
		t.Fatalf("a finished agent went on at %s, want %s, which holds its cache", got, home["finished0"])
	}
	if got := p.Status().Pool.Agents; got != 13 {
		t.Fatalf("%d agents run, want 13 once a finished one works again", got)
	}
}

func TestAQuestionTakesNoAgentsPlace(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	accounts := []string{"a", "b"}
	families := func() string {
		out := map[model.Family]int{}
		for _, a := range p.Status().Accounts {
			for f, n := range a.Agents {
				out[f] += n
			}
		}
		return fmt.Sprint(out)
	}
	home, _ := send(t, p, "turn", "s1", "", "claude-opus-5-5", accounts, weekly(0.3, 72*time.Hour), 200)
	chunk(t, p, "client-turn", `data: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}`)
	chunk(t, p, "client-turn", `data: {"type":"message_stop"}`)
	want := families()
	if want != "map[opus:1]" {
		t.Fatalf("agents = %s in an Opus turn, want map[opus:1]", want)
	}
	at, _ := sendBody(t, p, "q", "s1", "", "claude-haiku-5-5", []byte(question), accounts, nil, 200)
	if got := families(); got != want {
		t.Fatalf("agents = %s while a question runs, want %s", got, want)
	}
	if at != home {
		t.Fatalf("the question went to %s, want its agent's account %s", at, home)
	}
	chunk(t, p, "client-q", `data: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}`)
	chunk(t, p, "client-q", `data: {"type":"message_stop"}`)
	if got := families(); got != want {
		t.Fatalf("agents = %s once the question ended, want %s", got, want)
	}

	for i := range 12 {
		send(t, p, fmt.Sprintf("w%d", i), "main", fmt.Sprintf("working%d", i), "claude-fable-5", accounts, nil, 200)
	}
	if _, in := send(t, p, "sub-turn", "main", "turn", "claude-fable-5", accounts, nil, 200); !in.Terminate {
		t.Fatal("a new subagent started at a full pool")
	}
	if _, in := sendBody(t, p, "sub-q", "main", "new", "claude-fable-5", []byte(question), accounts, nil, 200); in.Terminate {
		t.Fatal("a subagent's question was refused at a full pool")
	}
}

func TestANewSubagentIsRefusedWhenEveryAccountIsFull(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	accounts := []string{"a", "b"}
	for i := 0; i < 12; i++ {
		send(t, p, fmt.Sprintf("r%d", i), "main", fmt.Sprintf("agent%d", i), "claude-fable-5", accounts, weekly(0.3, 72*time.Hour), 200)
	}
	_, in := send(t, p, "r-new", "main", "agent-new", "claude-fable-5", accounts, nil, 200)
	if !in.Terminate || in.StatusCode != http.StatusTooManyRequests || in.ResponseHeaders.Get("X-Should-Retry") != "false" {
		t.Fatalf("new subagent = %+v, want a 429 refusal", in)
	}
	if !strings.Contains(string(in.ResponseBody), "Retry this subagent in 3 minutes") {
		t.Fatalf("body = %s", in.ResponseBody)
	}
	if _, in := send(t, p, "r-old", "main", "agent3", "claude-fable-5", accounts, nil, 200); in.Terminate {
		t.Fatal("a running subagent must never be refused")
	}
	if _, in := send(t, p, "r-main", "other-session", "", "claude-fable-5", accounts, nil, 200); in.Terminate {
		t.Fatal("a primary agent must never be refused")
	}
	if _, in := send(t, p, "r-haiku", "main", "agent-h", "claude-haiku-5", accounts, nil, 200); in.Terminate {
		t.Fatal("haiku has its own limit")
	}
	send(t, p, "r-again", "main", "agent-again", "claude-fable-5", accounts, nil, 200)
	st := p.Status()
	if !st.Pool.LimitReached {
		t.Fatal("pool = false, want the agent limit reached")
	}
	if len(st.Log) != 1 || st.Log[0].Level != levelWarn || st.Log[0].Text != "oneclaude refused a new Fable subagent: every account reached its limit of 6." {
		t.Fatalf("log = %+v, want the refusals as one line", st.Log)
	}
	p.mu.Lock()
	pending := len(p.requests)
	p.mu.Unlock()
	if pending != 0 {
		t.Fatalf("%d intercepted requests never met their usage record", pending)
	}
}

func TestOtherProvidersAreDeclined(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	in := call[RequestInterceptResponse](t, p, MethodRequestInterceptBefore, RequestInterceptRequest{Model: "gpt-5", Headers: agentHeaders("s", "")})
	if len(in.Headers) != 0 || in.Terminate {
		t.Fatalf("intercept = %+v", in)
	}
	pick := call[SchedulerPickResponse](t, p, MethodSchedulerPick, SchedulerPickRequest{Provider: "codex", Model: "gpt-5", Candidates: []SchedulerAuthCandidate{{ID: "c", Provider: "codex"}}})
	if pick.Handled {
		t.Fatal("pick handled a codex request")
	}
}

func TestDisabledDeclinesEverything(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, "enabled: false")
	pick := call[SchedulerPickResponse](t, p, MethodSchedulerPick, SchedulerPickRequest{Provider: "claude", Model: "claude-opus-5-5", Candidates: []SchedulerAuthCandidate{{ID: "a", Provider: "claude"}}})
	if pick.Handled {
		t.Fatal("a disabled plugin handled a pick")
	}
}

func TestAThrottleIsLoggedOnceAndAQuotaRefusalIsNot(t *testing.T) {
	t.Parallel()
	now, setNow := testClock()
	p := newClockedPlugin(t, enabled, now)
	send(t, p, "r1", "s1", "", "claude-opus-5-5", []string{"claude-ada@x.json"}, http.Header{}, http.StatusTooManyRequests)
	send(t, p, "r2", "s2", "", "claude-opus-5-5", []string{"claude-ada@x.json"}, http.Header{}, http.StatusTooManyRequests)
	quota := weekly(1, time.Hour)
	quota.Set("anthropic-ratelimit-unified-status", "rejected")
	send(t, p, "r3", "s3", "", "claude-opus-5-5", []string{"claude-ada@x.json"}, quota, http.StatusTooManyRequests)
	st := p.Status()
	if len(st.Log) != 1 || st.Log[0].Text != "Anthropic rate limited ada (429)." {
		t.Fatalf("log = %+v, want the throttles as one line", st.Log)
	}
	if st.Accounts[0].ThrottledAt == nil || !st.Accounts[0].Empty {
		t.Fatalf("account = %+v, want throttled and its week spent", st.Accounts[0])
	}
	setNow(testNow.Add(episode))
	send(t, p, "r4", "s4", "", "claude-opus-5-5", []string{"claude-ada@x.json"}, http.Header{}, http.StatusTooManyRequests)
	if log := p.Status().Log; len(log) != 2 {
		t.Fatalf("log = %+v, want a second line once 10 minutes passed", log)
	}
}

func TestTheLogRecordsEachAccountsFailuresOncePerEpisodeAndLeavesOutCancelledRequests(t *testing.T) {
	t.Parallel()
	now, setNow := testClock()
	p := newClockedPlugin(t, enabled, now)
	fail := func(id, account string, status int) {
		call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: id, Provider: "claude", Model: "claude-opus-5-5", AuthID: account, Failed: true, Failure: UsageFailure{StatusCode: status}})
	}
	fail("cancelled", "claude-ada@x.json", statusClientClosed)
	fail("ada-1", "claude-ada@x.json", http.StatusInternalServerError)
	fail("ada-2", "claude-ada@x.json", http.StatusBadRequest)
	fail("bob-1", "claude-bob@x.json", http.StatusInternalServerError)
	fail("busy", "claude-ada@x.json", 529)
	setNow(testNow.Add(episode))
	fail("ada-3", "claude-ada@x.json", http.StatusBadGateway)
	var texts []string
	for _, e := range p.Status().Log {
		texts = append(texts, e.Level+" "+e.Text)
	}
	want := []string{
		"WARN Anthropic returned 500 Internal Server Error to ada.",
		"WARN Anthropic returned 500 Internal Server Error to bob.",
		"WARN Anthropic returned 529 Overloaded to ada.",
		"WARN Anthropic returned 502 Bad Gateway to ada.",
	}
	if !slices.Equal(texts, want) {
		t.Fatalf("log = %q, want %q: each account's failures once per 10 minutes, and no cancelled request", texts, want)
	}
}

func TestAConnectionThatFailsLogsItsCauseOnceForEveryAccount(t *testing.T) {
	t.Parallel()
	now, setNow := testClock()
	p := newClockedPlugin(t, enabled, now)
	fail := func(id, account string, status int, body string) {
		call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: id, Provider: "claude", Model: "claude-opus-5-5", AuthID: account, Failed: true, Failure: UsageFailure{StatusCode: status, Body: body}})
	}
	dns := `Post "https://api.anthropic.com/v1/messages?beta=true": claude tls: dial upstream: dial tcp: lookup api.anthropic.com on 127.0.0.53:53: read udp 127.0.0.1:50528->127.0.0.53:53: i/o timeout`
	for _, account := range []string{"claude-ada@x.json", "claude-bob@x.json", "claude-cy@x.json"} {
		fail("dns-"+account, account, 0, dns)
	}
	fail("ada-500", "claude-ada@x.json", http.StatusInternalServerError, "")
	setNow(testNow.Add(episode))
	fail("refused", "claude-bob@x.json", 0, `Post "https://api.anthropic.com/v1/messages?beta=true": claude tls: dial upstream: dial tcp 160.79.104.10:443: connect: connection refused`)
	var texts []string
	for _, e := range p.Status().Log {
		texts = append(texts, e.Level+" "+e.Text)
	}
	want := []string{
		"WARN oneclaude couldn't reach Anthropic: the DNS lookup of api.anthropic.com timed out.",
		"WARN Anthropic returned 500 Internal Server Error to ada.",
		"WARN oneclaude couldn't reach Anthropic: the connection was refused.",
	}
	if !slices.Equal(texts, want) {
		t.Fatalf("log = %q, want %q: one line per burst of failed connections, with its cause", texts, want)
	}
}

func TestEachFailedConnectionReadsAsItsCause(t *testing.T) {
	t.Parallel()
	for err, want := range map[string]string{
		`Post "https://api.anthropic.com/v1/messages?beta=true": claude tls: dial upstream: dial tcp: lookup api.anthropic.com on 127.0.0.53:53: read udp 127.0.0.1:50528->127.0.0.53:53: i/o timeout`: "the DNS lookup of api.anthropic.com timed out",
		`Post "https://api.anthropic.com/v1/messages?beta=true": dial tcp: lookup api.anthropic.com: no such host`:                                                                                     "the DNS lookup of api.anthropic.com failed",
		`Post "https://api.anthropic.com/v1/messages?beta=true": claude tls: dial upstream: dial tcp 160.79.104.10:443: connect: connection refused`:                                                   "the connection was refused",
		`Post "https://api.anthropic.com/v1/messages?beta=true": dial tcp 160.79.104.10:443: i/o timeout`:                                                                                              "the connection timed out",
		`Post "https://api.anthropic.com/v1/messages?beta=true": dial tcp 160.79.104.10:443: connect: network is unreachable`:                                                                          "the network is unreachable",
		`Post "https://api.anthropic.com/v1/messages?beta=true": read tcp 198.51.100.8:55242->160.79.104.10:443: read: connection reset by peer`:                                                       "the connection was reset",
		`Post "https://api.anthropic.com/v1/messages?beta=true": write tcp 198.51.100.8:52396->160.79.104.10:443: write: broken pipe`:                                                                  "the connection dropped",
		`Post "https://api.anthropic.com/v1/messages?beta=true": write tcp 198.51.100.8:55250->160.79.104.10:443: use of closed network connection`:                                                    "the connection dropped",
		`Post "https://api.anthropic.com/v1/messages?beta=true": EOF`:                                                                                                                                  "the connection dropped",
		`unexpected EOF`: "the connection dropped",
		`Post "https://api.anthropic.com/v1/messages?beta=true": claude tls: handshake upstream: EOF`:    "the TLS handshake failed",
		`Post "https://api.anthropic.com/v1/messages?beta=true": remote error: tls: bad record MAC`:      "the TLS connection failed (bad record MAC)",
		`Post "https://api.anthropic.com/v1/messages?beta=true": proxyconnect tcp: socks connect failed`: "proxyconnect tcp: socks connect failed",
		`Post "https://api.anthropic.com/v1/messages?beta=true": context deadline exceeded`:              "the request timed out",
		`tls handshake timeout: context deadline exceeded`:                                               "the TLS handshake timed out",
		``: "no answer came",
	} {
		if got := networkCause(err); got != want {
			t.Errorf("networkCause(%q) = %q, want %q", err, got, want)
		}
	}
}

func TestA504TheProxyMadeFromItsOwnDeadlineLogsTheNetworkLine(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "deadline", Provider: "claude", Model: "claude-opus-5-5", AuthID: "claude-ada@x.json", Failed: true, Failure: UsageFailure{StatusCode: http.StatusGatewayTimeout, Body: `Post "https://api.anthropic.com/v1/messages?beta=true": context deadline exceeded`}})
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "deadline-bob", Provider: "claude", Model: "claude-opus-5-5", AuthID: "claude-bob@x.json", Failed: true, Failure: UsageFailure{StatusCode: http.StatusGatewayTimeout, Body: `Post "https://api.anthropic.com/v1/messages?beta=true": context deadline exceeded`}})
	var texts []string
	for _, e := range p.Status().Log {
		texts = append(texts, e.Level+" "+e.Text)
	}
	if want := []string{"WARN oneclaude couldn't reach Anthropic: the request timed out."}; !slices.Equal(texts, want) {
		t.Fatalf("log = %q, want %q: the proxy's own deadline is no answer from Anthropic", texts, want)
	}
}

func TestA504FromAnthropicKeepsItsLine(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "gateway", Provider: "claude", Model: "claude-opus-5-5", AuthID: "claude-ada@x.json", Failed: true, Failure: UsageFailure{StatusCode: http.StatusGatewayTimeout, Body: `{"type":"error","error":{"type":"timeout_error","message":"Request timed out"}}`}})
	var texts []string
	for _, e := range p.Status().Log {
		texts = append(texts, e.Level+" "+e.Text)
	}
	if want := []string{"WARN Anthropic returned 504 Gateway Timeout to ada."}; !slices.Equal(texts, want) {
		t.Fatalf("log = %q, want %q", texts, want)
	}
}

func TestA504WithAnHTMLBodyFromACDNKeepsItsLine(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "cdn", Provider: "claude", Model: "claude-opus-5-5", AuthID: "claude-ada@x.json", Failed: true, Failure: UsageFailure{StatusCode: http.StatusGatewayTimeout, Body: `<html><head><title>504 Gateway Time-out</title></head><body><center><h1>504 Gateway Time-out</h1></center></body></html>`}})
	var texts []string
	for _, e := range p.Status().Log {
		texts = append(texts, e.Level+" "+e.Text)
	}
	if want := []string{"WARN Anthropic returned 504 Gateway Timeout to ada."}; !slices.Equal(texts, want) {
		t.Fatalf("log = %q, want %q: a CDN's page is an answer, so only the proxy's own deadline is no answer", texts, want)
	}
}

func TestABlockOnAnAccountThatJustAnsweredIsCleared(t *testing.T) {
	t.Parallel()
	var (
		mu    sync.Mutex
		reset []string
	)
	host := func(method string, payload []byte) ([]byte, error) {
		if method == MethodHostRoutingResetCooldown {
			var req HostRoutingResetCooldownRequest
			_ = json.Unmarshal(payload, &req)
			mu.Lock()
			reset = append(reset, req.AuthIndex)
			mu.Unlock()
		}
		return okEnvelope(emptyResult)
	}
	p := New(Options{Name: "oneclaude", NoPoller: true, Host: host, Now: func() time.Time { return testNow }})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir())})
	p.Call(MethodPluginRegister, cfg)
	defer p.Shutdown()
	notFound := UsageFailure{StatusCode: http.StatusNotFound, Body: `{"type":"error","error":{"type":"not_found_error","message":"No thread state was found"}}`}
	for _, account := range []string{"claude-ada@x.json", "claude-bob@x.json"} {
		call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "ok-" + account, Provider: "claude", Model: "claude-opus-5-5", AuthID: account})
		call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "404-" + account, Provider: "claude", Model: "claude-opus-5-5", AuthID: account, AuthIndex: "index-" + account, Failed: true, Failure: notFound})
	}
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "404-again", Provider: "claude", Model: "claude-opus-5-5", AuthID: "claude-ada@x.json", AuthIndex: "index-claude-ada@x.json", Failed: true, Failure: notFound})
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "404-new", Provider: "claude", Model: "claude-opus-5-5", AuthID: "claude-cy@x.json", AuthIndex: "index-cy", Failed: true, Failure: notFound})
	spent := weekly(1, time.Hour)
	spent.Set("anthropic-ratelimit-unified-status", "rejected")
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "ok-dan", Provider: "claude", Model: "claude-opus-5-5", AuthID: "claude-dan@x.json"})
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "spent-dan", Provider: "claude", Model: "claude-opus-5-5", AuthID: "claude-dan@x.json", Failed: true, Failure: UsageFailure{StatusCode: http.StatusTooManyRequests}, ResponseHeaders: spent})
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "404-dan", Provider: "claude", Model: "claude-opus-5-5", AuthID: "claude-dan@x.json", AuthIndex: "index-dan", Failed: true, Failure: notFound})
	p.host.drain(time.Minute)
	sort.Strings(reset)
	if !slices.Equal(reset, []string{"index-claude-ada@x.json", "index-claude-ada@x.json", "index-claude-bob@x.json"}) {
		t.Fatalf("reset = %v, want ada at each 404 and bob, which answered Opus 5.5 before, and not cy, or dan, whose week is spent", reset)
	}
	var texts []string
	for _, e := range p.Status().Log {
		texts = append(texts, e.Level+" "+e.Text)
	}
	sort.Strings(texts)
	want := []string{
		"INFO oneclaude cleared the proxy's blocks on ada, set after a 404 for Opus 5.5.",
		"INFO oneclaude cleared the proxy's blocks on bob, set after a 404 for Opus 5.5.",
		"WARN Anthropic returned 404 Not Found for Opus 5.5 on ada.",
		"WARN Anthropic returned 404 Not Found for Opus 5.5 on bob.",
		"WARN Anthropic returned 404 Not Found for Opus 5.5 on cy.",
		"WARN Anthropic returned 404 Not Found for Opus 5.5 on dan.",
	}
	if !slices.Equal(texts, want) {
		t.Fatalf("log = %q, want %q", texts, want)
	}
}

func TestUsageImportsTheRequestsFromBeforeTheLogOnceUnderNoAccountRecorded(t *testing.T) {
	t.Parallel()
	root := claudeProjects(t)
	folder := filepath.Join(root, "-Users-turing-dotfiles")
	before := model.Tokens{Input: 10, Output: 1_000_000}
	tenDaysAgo := testNow.AddDate(0, 0, -10)
	reply := func(at time.Time, message string, output int64) string {
		return fmt.Sprintf(`{"type":"assistant","message":{"model":"claude-opus-5-5","id":"%s","usage":{"input_tokens":10,"cache_creation_input_tokens":0,"cache_read_input_tokens":0,"output_tokens":%d}},"timestamp":"%s"}`+"\n", message, output, at.UTC().Format(time.RFC3339Nano))
	}
	appendTo(t, filepath.Join(folder, "s1.jsonl"), reply(tenDaysAgo, "msg_old", 1)+reply(tenDaysAgo, "msg_old", before.Output)+reply(testNow.Add(-time.Minute), "msg_logged", 5))
	appendTo(t, filepath.Join(folder, "s1", "subagents", "agent-a7.jsonl"), reply(tenDaysAgo.Add(time.Hour), "msg_review", before.Output))

	dir := logOneRequest(t)
	load := func() *Plugin { return loadWithTranscripts(t, root, dir) }
	p := load()
	agents := usageOf(t, p, "month", "agent")
	accounts := usageOf(t, p, "month", "account")
	p.Shutdown()
	if len(agents.Rows) != 2 || agents.Total.Tokens.Output != 2*before.Output+5 {
		t.Fatalf("by agent = %+v, want the old main request and its code-reviewer, once each, beside the logged one", agents)
	}
	if labels := []string{agents.Rows[0].Label, agents.Rows[1].Label}; !(labels[0] == "Main sessions" && labels[1] == "code-reviewer" || labels[1] == "Main sessions" && labels[0] == "code-reviewer") {
		t.Fatalf("by agent = %+v", agents.Rows)
	}
	unknown := slices.IndexFunc(accounts.Rows, func(row UsageRow) bool { return row.Label == "No account recorded" })
	if accounts.Total.Tokens != agents.Total.Tokens || unknown < 0 || accounts.Rows[unknown].Tokens.Output != 2*before.Output {
		t.Fatalf("by account = %+v, want every request, the imported ones under No account recorded", accounts)
	}

	again := load()
	defer again.Shutdown()
	if after := usageOf(t, again, "month", "agent"); after.Total.Tokens != agents.Total.Tokens {
		t.Fatalf("a second load = %+v, want the import once", after.Total)
	}
}

func TestTheImportCountsAResponseClaudeCodeWroteAsOneLinePerContentBlockOnce(t *testing.T) {
	t.Parallel()
	root := claudeProjects(t)
	at := testNow.AddDate(0, 0, -10)
	block := func(index int, output int64) string {
		return fmt.Sprintf(`{"type":"assistant","message":{"model":"claude-sonnet-5-5","id":"msg_011CgDDCyjiM6tftGKPphP6j","type":"message","role":"assistant","content":[{"type":"tool_use","id":"toolu_%d","name":"Read","input":{}}],"usage":{"input_tokens":3,"cache_creation_input_tokens":1200,"cache_read_input_tokens":26835,"output_tokens":%d}},"apiBlockIndex":%d,"requestRef":"8fdbd989-db6f-488e-bb76-b46cad3f7979","timestamp":"%s"}`+"\n",
			index, output, index, at.Add(time.Duration(index)*300*time.Millisecond).Format(time.RFC3339Nano))
	}
	appendTo(t, filepath.Join(root, "-Users-turing-dotfiles", "s1.jsonl"), block(0, 4)+block(1, 4)+block(2, 280))
	dir := logOneRequest(t)

	p := loadWithTranscripts(t, root, dir)
	usageOf(t, p, "month", "model")
	p.Shutdown()
	var imported []requestLine
	for _, line := range linesIn(t, filepath.Join(dir, "requests.jsonl")) {
		if line.Account == "" {
			imported = append(imported, line)
		}
	}
	if want := (model.Tokens{Input: 3, Output: 280, CacheRead: 26835, CacheWrite: 1200}); len(imported) != 1 || imported[0].Tokens != want {
		t.Fatalf("imported = %+v, want the one response with its final tokens %+v", imported, want)
	}
}

func TestTheImportLeavesOutRequestsToModelsThatAreNotClaude(t *testing.T) {
	t.Parallel()
	root := claudeProjects(t)
	at := testNow.AddDate(0, 0, -10).Format(time.RFC3339Nano)
	appendTo(t, filepath.Join(root, "-Users-turing-dotfiles", "s1.jsonl"),
		`{"type":"assistant","message":{"id":"resp_0bce8705e77acffe","type":"message","role":"assistant","model":"gpt-6-astra","usage":{"input_tokens":24405,"cache_creation_input_tokens":0,"cache_read_input_tokens":0,"output_tokens":49}},"timestamp":"`+at+`"}`+"\n"+
			`{"type":"assistant","message":{"model":"claude-opus-5-5","id":"msg_claude","usage":{"input_tokens":10,"cache_creation_input_tokens":0,"cache_read_input_tokens":0,"output_tokens":7}},"timestamp":"`+at+`"}`+"\n")
	p := loadWithTranscripts(t, root, logOneRequest(t))
	defer p.Shutdown()
	if models := usageOf(t, p, "month", "model"); len(models.Rows) != 1 || models.Rows[0].Label != "Opus 5.5" || models.Total.Tokens.Input != 10 {
		t.Fatalf("by model = %+v, want only the Claude request beside the logged one", models)
	}
}

func TestALoadRepairsTheLinesAnEarlierImportCountedOncePerContentBlockOnce(t *testing.T) {
	t.Parallel()
	at := testNow.AddDate(0, 0, -10)
	imported := func(after time.Duration, modelID, project string, tokens model.Tokens) requestLine {
		return requestLine{At: at.Add(after), Model: modelID, Family: model.FamilyOf(modelID), Project: project, Outcome: "ok", Tokens: tokens}
	}
	block := model.Tokens{Input: 3, Output: 4, CacheRead: 26835, CacheWrite: 1200}
	final := block
	final.Output = 280
	next := model.Tokens{Input: 1, Output: 90, CacheRead: 28035, CacheWrite: 400}
	dir := t.TempDir()
	written := []requestLine{
		imported(0, "claude-sonnet-5-5", "cmod", block),
		imported(300*time.Millisecond, "claude-sonnet-5-5", "cmod", block),
		imported(400*time.Millisecond, "gpt-6-astra", "cmod", model.Tokens{Input: 24405, Output: 49}),
		imported(600*time.Millisecond, "claude-sonnet-5-5", "cmod", final),
		imported(10*time.Second, "claude-sonnet-5-5", "cmod", next),
		imported(20*time.Second, "claude-sonnet-5-5", "dotfiles", next),
		{At: testNow.Add(-time.Minute), Model: "claude-opus-5-5", Family: "opus", Account: "0000beef", Outcome: "ok", Tokens: model.Tokens{Output: 5}},
	}
	writeLog := func() {
		var log bytes.Buffer
		for _, line := range written {
			raw, _ := json.Marshal(line)
			log.Write(append(raw, '\n'))
		}
		if err := os.WriteFile(filepath.Join(dir, "requests.jsonl"), log.Bytes(), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	writeLog()
	if err := os.WriteFile(filepath.Join(dir, "usage.json"), []byte(`{"imported":true}`), 0o600); err != nil {
		t.Fatal(err)
	}
	load := func() []requestLine {
		p := loadWithTranscripts(t, "", dir)
		usageOf(t, p, "month", "model")
		p.Shutdown()
		return linesIn(t, filepath.Join(dir, "requests.jsonl"))
	}

	repaired := load()
	want := []model.Tokens{final, next, next, {Output: 5}}
	var got []model.Tokens
	for _, line := range repaired {
		got = append(got, line.Tokens)
	}
	if !slices.Equal(got, want) || repaired[1].Project != "cmod" || repaired[2].Project != "dotfiles" {
		t.Fatalf("log = %+v, want the response's last line, the next request, the same tokens in another project, and the logged line", repaired)
	}
	var saved savedUsage
	if err := usage.ReadJSON(filepath.Join(dir, "usage.json"), &saved); err != nil || !saved.Repaired {
		t.Fatalf("usage.json = %+v, %v, want repaired", saved, err)
	}

	writeLog()
	if again := load(); len(again) != len(written) {
		t.Fatalf("a second load = %d lines, want the %d written after the repair, as the repair runs once", len(again), len(written))
	}
}

// logOneRequest is a data folder whose request log holds one request, a
// minute ago, so the import reads the transcripts from before it.
func logOneRequest(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	logged, _ := json.Marshal(requestLine{At: testNow.Add(-time.Minute), Model: "claude-opus-5-5", Family: "opus", Account: "0000beef", Outcome: "ok", Tokens: model.Tokens{Output: 5}})
	if err := os.WriteFile(filepath.Join(dir, "requests.jsonl"), append(logged, '\n'), 0o600); err != nil {
		t.Fatal(err)
	}
	return dir
}

func loadWithTranscripts(t *testing.T, root, dir string) *Plugin {
	t.Helper()
	p := New(Options{Name: "oneclaude", NoPoller: true, ClaudeProjects: root, Now: func() time.Time { return testNow }})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + dir)})
	p.Call(MethodPluginRegister, cfg)
	call[ManagementRegistrationResponse](t, p, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	return p
}

func appendTo(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.WriteString(text); err != nil {
		t.Fatal(err)
	}
}

func linesIn(t *testing.T, path string) []requestLine {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var lines []requestLine
	for _, text := range bytes.Split(bytes.TrimSpace(raw), []byte("\n")) {
		var line requestLine
		if err := json.Unmarshal(text, &line); err != nil {
			t.Fatal(err)
		}
		lines = append(lines, line)
	}
	return lines
}

func TestTimeStepsByTheHourOverADayAndByTheWeekOver90Days(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	var log bytes.Buffer
	for _, at := range []time.Time{testNow.Add(-3 * time.Hour), testNow.Add(-time.Hour), testNow.AddDate(0, 0, -40)} {
		line, _ := json.Marshal(requestLine{At: at, Model: "claude-opus-5-5", Family: "opus", Account: "0000beef", Outcome: "ok", Tokens: model.Tokens{Output: 1000}})
		log.Write(append(line, '\n'))
	}
	if err := os.WriteFile(filepath.Join(dir, "requests.jsonl"), log.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	p := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return testNow }})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + dir)})
	p.Call(MethodPluginRegister, cfg)
	defer p.Shutdown()
	call[ManagementRegistrationResponse](t, p, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	hours := usageOf(t, p, "today", "time")
	if len(hours.Rows) != 2 || hours.Rows[0].Label != testNow.Add(-time.Hour).In(time.Local).Format("15")+":00" || hours.Total.Label != "All hours" {
		t.Fatalf("today by time = %+v, want two hours, newest first", hours)
	}
	weeks := usageOf(t, p, "quarter", "time")
	if len(weeks.Rows) != 2 || !strings.HasPrefix(weeks.Rows[1].Label, "Week of ") || weeks.Total.Label != "All weeks" {
		t.Fatalf("90 days by time = %+v, want two weeks", weeks)
	}
}

func TestGarbageNeverFailsARequest(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	for _, method := range []string{MethodRequestInterceptBefore, MethodSchedulerPick, MethodUsageHandle, MethodManagementHandle} {
		if raw, ok := p.Call(method, []byte("{not json")); !ok {
			t.Errorf("%s failed on garbage: %s", method, raw)
		}
	}
}

func TestAPanicNeverFailsARequest(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	p.agents = nil
	pick := call[SchedulerPickResponse](t, p, MethodSchedulerPick, SchedulerPickRequest{Provider: "claude", Model: "claude-opus-5-5", Options: SchedulerOptions{Headers: map[string][]string{headerKey: {"s1"}}}, Candidates: []SchedulerAuthCandidate{{ID: "a", Provider: "claude"}}})
	if pick.Handled {
		t.Fatal("a panicking pick must decline to the proxy's own routing")
	}
	in := call[RequestInterceptResponse](t, p, MethodRequestInterceptBefore, RequestInterceptRequest{Model: "claude-opus-5-5", Headers: agentHeaders("s1", "sub")})
	if in.Terminate {
		t.Fatal("a panicking interceptor must pass the request through")
	}
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "r", Provider: "claude", AuthID: "a"})
}

func TestTheDashboardIsThePanelsFirstPageAndTheStatusKeepsItsJSON(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	send(t, p, "r1", "s1", "", "claude-opus-5-5", []string{"claude-turing@example.com.json"}, weekly(0.58, 48*time.Hour), 200)
	reg := call[ManagementRegistrationResponse](t, p, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	var pages []string
	served := map[string]bool{}
	for _, r := range reg.Resources {
		served[r.Path] = true
		if r.Menu != "" {
			pages = append(pages, r.Path)
		}
	}
	sort.Strings(pages)
	if len(pages) == 0 || pages[0] != "/v0/resource/plugins/oneclaude/dashboard" || !served["/v0/resource/plugins/oneclaude/status.json"] {
		t.Fatalf("resources = %+v", reg.Resources)
	}

	page := call[ManagementResponse](t, p, MethodManagementHandle, ManagementRequest{Method: "GET", Path: "/v0/resource/plugins/oneclaude/dashboard"})
	if page.StatusCode != 200 || !strings.HasPrefix(page.Headers.Get("Content-Type"), "text/html") || !bytes.Contains(page.Body, []byte("<title>oneclaude</title>")) {
		t.Fatalf("dashboard = %d %v", page.StatusCode, page.Headers)
	}
	_, rest, _ := bytes.Cut(page.Body, []byte("<script>"))
	script, _, _ := bytes.Cut(rest, []byte("</script>"))
	sum := sha256.Sum256(script)
	if len(script) == 0 || !strings.Contains(page.Headers.Get("Content-Security-Policy"), "'sha256-"+base64.StdEncoding.EncodeToString(sum[:])+"'") {
		t.Fatalf("the policy %q does not admit the page's script", page.Headers.Get("Content-Security-Policy"))
	}

	resp := call[ManagementResponse](t, p, MethodManagementHandle, ManagementRequest{Method: "GET", Path: "/v0/resource/plugins/oneclaude/status.json"})
	var st Status
	if resp.StatusCode != 200 || json.Unmarshal(resp.Body, &st) != nil {
		t.Fatalf("status = %d %s", resp.StatusCode, resp.Body)
	}
	if st.Pool.Used != 0.58 || st.Pool.Agents != 1 || st.Accounts[0].Name != "turing" {
		t.Fatalf("status = %+v", st)
	}
	if strings.Contains(string(resp.Body), "example.com") {
		t.Fatal("the status leaks an account address")
	}
}

func TestAConversationKeepsItsAccountAcrossAReload(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + dir)})
	p := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return testNow }})
	p.Call(MethodPluginRegister, cfg)
	send(t, p, "r1", "s1", "", "claude-opus-5-5", []string{"behind"}, weekly(0.6, 20*time.Hour), 200)
	p.Shutdown()
	again := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return testNow }})
	again.Call(MethodPluginRegister, cfg)
	defer again.Shutdown()
	send(t, again, "r2", "s2", "", "claude-opus-5-5", []string{"ahead"}, weekly(0.1, 6*24*time.Hour), 200)
	if got, _ := send(t, again, "r3", "s1", "", "claude-opus-5-5", []string{"ahead", "behind"}, nil, 200); got != "behind" {
		t.Fatalf("after a reload the conversation moved to %q, want behind", got)
	}
}

func TestUsageSurvivesARestart(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + dir)})
	p := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return testNow }})
	p.Call(MethodPluginRegister, cfg)
	send(t, p, "r1", "s1", "", "claude-opus-5-5", []string{"a"}, weekly(0.42, 48*time.Hour), 200)
	p.Shutdown()
	again := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return testNow }})
	again.Call(MethodPluginRegister, cfg)
	defer again.Shutdown()
	if st := again.Status(); st.Pool.Used != 0.42 {
		t.Fatalf("after restart used = %v, want 0.42", st.Pool.Used)
	}
}

const paceReset = 100 * time.Hour

func spendQuota(t *testing.T, p *Plugin, rid, account string, dollars, used float64) {
	t.Helper()
	in := call[RequestInterceptResponse](t, p, MethodRequestInterceptBefore, RequestInterceptRequest{RequestID: "client-" + rid, TraceID: rid, Model: "claude-opus-5-5", Headers: agentHeaders(rid, "")})
	pick := call[SchedulerPickResponse](t, p, MethodSchedulerPick, SchedulerPickRequest{Provider: "claude", Model: "claude-opus-5-5", Options: SchedulerOptions{Headers: in.Headers}, Candidates: []SchedulerAuthCandidate{{ID: account, Provider: "claude"}}})
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "attempt-" + rid, TraceID: rid, Provider: "claude", Model: "claude-opus-5-5", AuthID: pick.AuthID, ResponseHeaders: weekly(used, paceReset), Detail: UsageDetail{OutputTokens: int64(dollars * 1e6 / 20)}})
}

func spendADay(t *testing.T, p *Plugin, set func(time.Time), readings func(hour int) float64) {
	t.Helper()
	for hour := 0; hour < 24; hour++ {
		set(testNow.Add(time.Duration(hour-24) * time.Hour))
		spendQuota(t, p, fmt.Sprintf("r%d", hour), "a", 10, readings(hour))
	}
}

// pacePlugin loads before the requests a pace test replays, as the pool does,
// so its read of the request log back finds none of them.
func pacePlugin(t *testing.T) (*Plugin, func(time.Time)) {
	t.Helper()
	now, set := testClock()
	set(testNow.Add(-paceLearns))
	return newClockedPlugin(t, enabled, now), set
}

func paceOf(t *testing.T, p *Plugin) float64 {
	t.Helper()
	pace := p.Status().Pool.Pace
	if pace == nil {
		t.Fatal("the pool's pace is unknown")
	}
	return *pace
}

func TestPaceIsHowFastThePoolSpendsNowAgainstWhatItsQuotaAffords(t *testing.T) {
	t.Parallel()
	p, set := pacePlugin(t)
	spendADay(t, p, set, func(hour int) float64 { return 0.06 + 0.01*float64(hour) })
	set(testNow.Add(-10 * time.Minute))
	spendQuota(t, p, "now", "a", 10, 0.30)
	set(testNow)
	pointPerTenDollars, quarterHoursPerHour, left := 0.001, 4.0, 0.70
	if got, want := paceOf(t, p), 10*quarterHoursPerHour*pointPerTenDollars/(left/paceReset.Hours())-1; math.Abs(got-want) > 1e-9 {
		t.Fatalf("pace = %v, want %v", got, want)
	}
	set(testNow.Add(20 * time.Minute))
	if got := paceOf(t, p); got != -1 {
		t.Fatalf("pace with nothing spent in 15 minutes = %v, want -1", got)
	}
}

func TestPaceLearnsAcrossANewWeek(t *testing.T) {
	t.Parallel()
	p, set := pacePlugin(t)
	spendADay(t, p, set, func(hour int) float64 {
		if hour < 12 {
			return 0.80 + 0.01*float64(hour)
		}
		return 0.01 * float64(hour-12)
	})
	set(testNow.Add(-5 * time.Minute))
	spendQuota(t, p, "now", "a", 10, 0.12)
	set(testNow)
	if got, want := paceOf(t, p), 10*4*0.001/(0.88/paceReset.Hours())-1; math.Abs(got-want) > 1e-9 {
		t.Fatalf("pace = %v, want %v", got, want)
	}
}

func TestPaceKnowsAFreshWeekFromTheWeekBefore(t *testing.T) {
	t.Parallel()
	p, set := pacePlugin(t)
	for hour := 0; hour < 24; hour++ {
		set(testNow.Add(time.Duration(hour-120) * time.Hour))
		spendQuota(t, p, fmt.Sprintf("r%d", hour), "a", 10, 0.50+0.01*float64(hour))
	}
	set(testNow.Add(-5 * time.Minute))
	spendQuota(t, p, "now", "a", 10, 0)
	set(testNow)
	pointPerTenDollars, quarterHoursPerHour, left := 0.001, 4.0, 1.0
	if got, want := paceOf(t, p), 10*quarterHoursPerHour*pointPerTenDollars/(left/paceReset.Hours())-1; math.Abs(got-want) > 1e-9 {
		t.Fatalf("pace = %v, want %v", got, want)
	}
}

func TestAnAccountWithNoQuotaMovedTakesThePoolsQuotaPerDollar(t *testing.T) {
	t.Parallel()
	p, set := pacePlugin(t)
	spendADay(t, p, set, func(hour int) float64 { return 0.06 + 0.01*float64(hour) })
	set(testNow.Add(-5 * time.Minute))
	spendQuota(t, p, "new", "b", 10, 0)
	set(testNow)
	pointPerTenDollars, quarterHoursPerHour := 0.001, 4.0
	affordable := (1-0.29)/paceReset.Hours() + 1/paceReset.Hours()
	if got, want := paceOf(t, p), 10*quarterHoursPerHour*pointPerTenDollars/affordable-1; math.Abs(got-want) > 1e-9 {
		t.Fatalf("pace = %v, want %v", got, want)
	}
}

func TestPaceIsUnknownUntilTheQuotaPerDollarIsLearned(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	spendQuota(t, p, "r1", "a", 10, 0.30)
	if st := p.Status(); st.Pool.Pace != nil {
		t.Fatalf("pace = %v with no quota per dollar learned, want unknown", *st.Pool.Pace)
	}
}

func TestPaceLearnsFromTheRequestLogAfterAReload(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + dir)})
	now, set := testClock()
	set(testNow.Add(-paceLearns))
	p := New(Options{Name: "oneclaude", NoPoller: true, Now: now})
	p.Call(MethodPluginRegister, cfg)
	spendADay(t, p, set, func(hour int) float64 { return 0.06 + 0.01*float64(hour) })
	set(testNow.Add(-10 * time.Minute))
	spendQuota(t, p, "now", "a", 10, 0.30)
	set(testNow)
	want := paceOf(t, p)
	p.Shutdown()
	again := New(Options{Name: "oneclaude", NoPoller: true, Now: now})
	again.Call(MethodPluginRegister, cfg)
	defer again.Shutdown()
	again.History()
	if got := paceOf(t, again); math.Abs(got-want) > 1e-9 {
		t.Fatalf("pace after a reload = %v, want %v", got, want)
	}
}

func history(t *testing.T, p *Plugin) (History, string) {
	t.Helper()
	resp := call[ManagementResponse](t, p, MethodManagementHandle, ManagementRequest{Method: "GET", Path: "/v0/resource/plugins/oneclaude/history.json"})
	var h History
	if resp.StatusCode != 200 || json.Unmarshal(resp.Body, &h) != nil {
		t.Fatalf("history = %d %s", resp.StatusCode, resp.Body)
	}
	return h, string(resp.Body)
}

func requestsIn(h History) (total int, byHour map[int64]int) {
	byHour = map[int64]int{}
	for _, a := range h.Accounts {
		for _, hour := range a.Hours {
			total += hour.Requests
			byHour[hour.At.Unix()] += hour.Requests
		}
	}
	return total, byHour
}

func TestHistoryCountsEachAccountsRequestsByTheHour(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	call[ManagementRegistrationResponse](t, p, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	account := []string{"claude-turing@example.com.json"}
	send(t, p, "r1", "s1", "", "claude-opus-5-5", account, weekly(0.5, 48*time.Hour), 200)
	send(t, p, "r2", "s1", "", "claude-opus-5-5", account, nil, http.StatusTooManyRequests)
	h, body := history(t, p)
	if len(h.Accounts) != 1 || h.Accounts[0].Name != "turing" || len(h.Accounts[0].Hours) != 1 {
		t.Fatalf("history = %+v", h)
	}
	hour := h.Accounts[0].Hours[0]
	if !hour.At.Equal(testNow) || hour.Requests != 2 || hour.Outcomes["ok"] != 1 || hour.Outcomes["throttled"] != 1 {
		t.Fatalf("hour = %+v", hour)
	}
	if strings.Contains(body, "example.com") {
		t.Fatal("the history leaks an account address")
	}
}

func TestHistoryKeepsTheRequestsOfAnEarlierLoad(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + dir)})
	account := []string{"claude-turing@example.com.json"}
	p := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return testNow }})
	p.Call(MethodPluginRegister, cfg)
	call[ManagementRegistrationResponse](t, p, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	send(t, p, "r1", "s1", "", "claude-opus-5-5", account, weekly(0.5, 48*time.Hour), 200)
	send(t, p, "r2", "s1", "", "claude-opus-5-5", account, weekly(0.51, 48*time.Hour), 200)
	p.Shutdown()

	later := testNow.Add(time.Hour)
	again := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return later }})
	again.Call(MethodPluginRegister, cfg)
	defer again.Shutdown()
	call[ManagementRegistrationResponse](t, again, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	send(t, again, "r3", "s1", "", "claude-opus-5-5", account, weekly(0.52, 48*time.Hour), 200)
	h, _ := history(t, again)
	total, byHour := requestsIn(h)
	if total != 3 || byHour[testNow.Unix()] != 2 || byHour[later.Unix()] != 1 || len(h.Accounts) != 1 || h.Accounts[0].Name != "turing" {
		t.Fatalf("history = %+v, want 2 requests before the restart and 1 after, each once", h)
	}
	second, _ := history(t, again)
	if total, _ := requestsIn(second); total != 3 {
		t.Fatalf("a second read counted %d requests, want 3", total)
	}
}

func TestHistoryReadsOnlyTheLastWeekOfTheRequestLog(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	var log bytes.Buffer
	for hoursAgo := 240; hoursAgo >= 1; hoursAgo-- {
		for i := 0; i < 4; i++ {
			line, _ := json.Marshal(requestLine{At: testNow.Add(-time.Duration(hoursAgo)*time.Hour + time.Duration(i)*time.Minute), Family: "opus", Project: strings.Repeat("p", 1000), Account: "0000beef", Outcome: "ok"})
			log.Write(append(line, '\n'))
		}
	}
	if log.Len() <= 1<<20 {
		t.Fatalf("the log is %d bytes, want more than one read chunk", log.Len())
	}
	if err := os.WriteFile(filepath.Join(dir, "requests.jsonl"), log.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + dir)})
	p := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return testNow }})
	p.Call(MethodPluginRegister, cfg)
	defer p.Shutdown()
	call[ManagementRegistrationResponse](t, p, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	h, _ := history(t, p)
	total, byHour := requestsIn(h)
	if total != 168*4 || len(byHour) != 168 || byHour[testNow.Add(-168*time.Hour).Unix()] != 4 || byHour[testNow.Add(-169*time.Hour).Unix()] != 0 {
		t.Fatalf("history holds %d requests in %d hours, want %d in 168", total, len(byHour), 168*4)
	}
}

// spend runs one answered request that used tokens.
func spend(t *testing.T, p *Plugin, rid, session, agent, model, account string, detail UsageDetail) {
	t.Helper()
	in := call[RequestInterceptResponse](t, p, MethodRequestInterceptBefore, RequestInterceptRequest{RequestID: "client-" + rid, TraceID: rid, Model: model, Headers: agentHeaders(session, agent)})
	pick := call[SchedulerPickResponse](t, p, MethodSchedulerPick, SchedulerPickRequest{Provider: "claude", Model: model, Options: SchedulerOptions{Headers: in.Headers}, Candidates: []SchedulerAuthCandidate{{ID: account, Provider: "claude"}}})
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "attempt-" + rid, TraceID: rid, Provider: "claude", Model: model, AuthID: pick.AuthID, Detail: detail})
}

// claudeProjects writes what Claude Code keeps for session s1 in the project
// dotfiles, with its subagent a7, a code-reviewer.
func claudeProjects(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	folder := filepath.Join(root, "-Users-turing-dotfiles")
	files := map[string]string{
		filepath.Join(folder, "s1.jsonl"):                              `{"type":"user","cwd":"/Users/turing/dotfiles"}`,
		filepath.Join(folder, "s1", "subagents", "agent-a7.meta.json"): `{"agentType":"code-reviewer"}`,
	}
	for path, text := range files {
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text+"\n"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return root
}

func usageOf(t *testing.T, p *Plugin, period, by string) UsageTable {
	t.Helper()
	return usageIn(t, p, period, by, "")
}

func usageIn(t *testing.T, p *Plugin, period, by, project string) UsageTable {
	t.Helper()
	resp := call[ManagementResponse](t, p, MethodManagementHandle, ManagementRequest{Method: "GET", Path: "/v0/resource/plugins/oneclaude/usage.json", Query: url.Values{"period": {period}, "by": {by}, "units": {"cost"}, "project": {project}}})
	var table UsageTable
	if resp.StatusCode != 200 || json.Unmarshal(resp.Body, &table) != nil {
		t.Fatalf("usage = %d %s", resp.StatusCode, resp.Body)
	}
	return table
}

func costOf(row UsageRow) float64 {
	return row.amount("cost")
}

func TestUsageSplitsAPeriodByAccountModelAgentAndProjectAtListPrices(t *testing.T) {
	t.Parallel()
	p := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return testNow }})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir())})
	p.Call(MethodPluginRegister, cfg)
	defer p.Shutdown()
	sendRecord(t, p, sessionRecord{Session: "s1", Project: "/Users/turing/dotfiles", Agents: map[string]string{"a7": "code-reviewer"}})
	account := "claude-turing@example.com.json"
	spend(t, p, "r1", "s1", "", "claude-opus-5-5", account, UsageDetail{InputTokens: 2, OutputTokens: 127, CacheCreationTokens: 43544})
	spend(t, p, "r2", "s1", "", "claude-opus-5-5", account, UsageDetail{InputTokens: 2, OutputTokens: 127, CacheCreationTokens: 43544})
	spend(t, p, "r3", "s1", "a7", "claude-sonnet-5-5-20261001", account, UsageDetail{CacheReadTokens: 1_000_000, CacheCreationTokens: 100_000})
	spend(t, p, "r4", "elsewhere", "", "claude-haiku-5-5", account, UsageDetail{OutputTokens: 1_000_000})

	agents := usageOf(t, p, "today", "agent")
	if agents.Today != testNow.In(time.Local).Format("2006-01-02") || len(agents.Rows) != 2 || agents.Total.Label != "All agents" {
		t.Fatalf("by agent = %+v", agents)
	}
	main, review := agents.Rows[0], agents.Rows[1]
	if main.Label != "Main sessions" || main.Tokens.CacheWrite != 87088 || math.Abs(costOf(main)-(2*0.3509+0.5)) > 1e-9 {
		t.Fatalf("main sessions = %+v, want both Opus requests and the Haiku one", main)
	}
	if review.Label != "code-reviewer" || math.Abs(costOf(review)-(0.1+0.25)) > 1e-9 {
		t.Fatalf("subagent = %+v, want its cache writes at the 5-minute rate", review)
	}
	projects := usageOf(t, p, "today", "project")
	if projects.Rows[0].Label != "dotfiles" || projects.Rows[1].Label != "Not recorded" || projects.Rows[1].Key != "" {
		t.Fatalf("by project = %+v, want dotfiles, then the session no mod sent a record for", projects.Rows)
	}
	models := usageOf(t, p, "today", "model")
	if models.Rows[0].Label != "Opus 5.5" || models.Rows[1].Label != "Haiku 5.5" || models.Rows[2].Label != "Sonnet 5.5" {
		t.Fatalf("by model = %+v, want the costliest first", models.Rows)
	}
	accounts := usageOf(t, p, "yesterday", "account")
	if len(accounts.Rows) != 1 || accounts.Rows[0].Label != "turing" || costOf(accounts.Rows[0]) != 0 || len(accounts.Days) != chartDays {
		t.Fatalf("yesterday = %+v, want turing with nothing, and 30 chart days", accounts)
	}
	if last := accounts.Days[chartDays-1]; last.Day != agents.Today || len(last.Rows) != 1 || last.Rows[0].Label != "turing" {
		t.Fatalf("today's chart day = %+v, by account", last)
	}
}

func TestUsageSplitsADayBySessionAndStepsOneProjectByTheMinute(t *testing.T) {
	t.Parallel()
	now, setNow := testClock()
	p := New(Options{Name: "oneclaude", NoPoller: true, Now: now})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir())})
	p.Call(MethodPluginRegister, cfg)
	defer p.Shutdown()
	sendRecord(t, p, sessionRecord{Session: "s1", Project: "/Users/turing/dotfiles"})
	sendRecord(t, p, sessionRecord{Session: "s2", Project: "/Users/turing/cmod"})
	account := "claude-turing@example.com.json"
	spend(t, p, "r1", "s1", "", "claude-opus-5-5", account, UsageDetail{OutputTokens: 100})
	spend(t, p, "r2", "s2", "", "claude-opus-5-5", account, UsageDetail{OutputTokens: 7})
	setNow(now().Add(time.Minute))
	spend(t, p, "r3", "s1", "", "claude-opus-5-5", account, UsageDetail{OutputTokens: 20})

	sessions := usageOf(t, p, "today", "session")
	if len(sessions.Rows) != 2 || sessions.Rows[0].Key != "s1" || sessions.Rows[0].Tokens.Output != 120 || sessions.Rows[1].Key != "s2" || sessions.Rows[1].Tokens.Output != 7 || sessions.Total.Label != "All sessions" {
		t.Fatalf("by session = %+v, want s1 with 120 output tokens, then s2 with 7", sessions)
	}
	minutes := usageIn(t, p, "today", "minute", "dotfiles")
	first, second := testNow.In(time.Local), now().In(time.Local)
	if len(minutes.Rows) != 2 || minutes.Rows[0].Key != second.Format("2006-01-02 15:04") || minutes.Rows[0].Label != second.Format("15:04") || minutes.Rows[0].Tokens.Output != 20 || minutes.Rows[1].Label != first.Format("15:04") || minutes.Rows[1].Tokens.Output != 100 {
		t.Fatalf("dotfiles by minute = %+v, want its two minutes newest first, without cmod's request", minutes.Rows)
	}
	if minutes.Total.Label != "All minutes" || minutes.Total.Tokens.Output != 120 {
		t.Fatalf("dotfiles total = %+v, want 120 output tokens", minutes.Total)
	}
	if cmod := usageIn(t, p, "today", "session", "cmod"); len(cmod.Rows) != 1 || cmod.Rows[0].Key != "s2" || cmod.Total.Tokens.Output != 7 {
		t.Fatalf("cmod by session = %+v, want s2 alone", cmod)
	}
	if week := usageIn(t, p, "week", "minute", "dotfiles"); len(week.Rows) != 1 || week.Rows[0].Key != first.Format("2006-01-02") || week.Total.Label != "All days" {
		t.Fatalf("dotfiles' week by minute = %+v, want it by the day", week)
	}
}

func TestUsageCountsAProjectsCheckoutsTogetherAndEachWorktreeApart(t *testing.T) {
	t.Parallel()
	now := testNow
	dir := t.TempDir()
	p := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return now }})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + dir)})
	p.Call(MethodPluginRegister, cfg)
	sendRecord(t, p, sessionRecord{Session: "s1", Project: "/Users/turing/dent/worktrees/design", Repository: "dent"})
	sendRecord(t, p, sessionRecord{Session: "s2", Project: "/Users/turing/blueprint/worktrees/design", Repository: "blueprint"})
	sendRecord(t, p, sessionRecord{Session: "s3", Project: "/Users/turing/dent", Repository: "dent"})
	sendRecord(t, p, sessionRecord{Session: "s4", Project: "/Users/turing/notes"})
	account := "claude-turing@example.com.json"
	spend(t, p, "r1", "s1", "", "claude-opus-5-5", account, UsageDetail{OutputTokens: 100})
	spend(t, p, "r2", "s2", "", "claude-opus-5-5", account, UsageDetail{OutputTokens: 7})
	spend(t, p, "r3", "s3", "", "claude-opus-5-5", account, UsageDetail{OutputTokens: 30})
	spend(t, p, "r4", "s4", "", "claude-opus-5-5", account, UsageDetail{OutputTokens: 2})
	spend(t, p, "r5", "elsewhere", "", "claude-opus-5-5", account, UsageDetail{OutputTokens: 1})
	outputs := func(table UsageTable) string {
		var rows []string
		for _, row := range table.Rows {
			rows = append(rows, fmt.Sprintf("%s %d", row.Label, row.Tokens.Output))
		}
		return strings.Join(rows, ", ")
	}

	check := func(p *Plugin, when string) {
		t.Helper()
		if got, want := outputs(usageOf(t, p, "today", "project")), "dent 130, blueprint 7, notes 2, Not recorded 1"; got != want {
			t.Fatalf("%s: by project = %s, want %s", when, got, want)
		}
		trees := usageOf(t, p, "today", "worktree")
		if got, want := outputs(trees), "dent/design 100, dent 30, blueprint/design 7, notes 2, Not recorded 1"; got != want || trees.Total.Label != "All worktrees" {
			t.Fatalf("%s: by worktree = %s under %s, want %s", when, got, trees.Total.Label, want)
		}
		if got, want := outputs(usageIn(t, p, "today", "worktree", "dent")), "dent/design 100, dent 30"; got != want {
			t.Fatalf("%s: dent by worktree = %s, want %s", when, got, want)
		}
		if dent := usageIn(t, p, "today", "session", "/Users/turing/dent/worktrees/design"); len(dent.Rows) != 1 || dent.Rows[0].Key != "s1" || dent.Total.Tokens.Output != 100 {
			t.Fatalf("%s: dent's design by session = %+v, want s1 alone with 100", when, dent)
		}
		if minutes := usageIn(t, p, "today", "minute", "/Users/turing/blueprint/worktrees/design"); len(minutes.Rows) != 1 || minutes.Total.Tokens.Output != 7 {
			t.Fatalf("%s: blueprint's design by minute = %+v, want one minute with 7", when, minutes)
		}
	}
	check(p, "live")
	p.Shutdown()

	reloaded := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return now.Add(time.Minute) }})
	reloaded.Call(MethodPluginRegister, cfg)
	defer reloaded.Shutdown()
	call[ManagementRegistrationResponse](t, reloaded, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	check(reloaded, "read back from the log")
}

// A program that calls the proxy itself runs in no Claude Code session, and
// names its project as OpenAI's API has a program name one.
func TestUsageCountsAProgramOutsideClaudeCodeUnderTheProjectItNames(t *testing.T) {
	t.Parallel()
	now := testNow
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir())})
	p := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return now }})
	p.Call(MethodPluginRegister, cfg)
	sendRecord(t, p, sessionRecord{Session: "s1", Project: "/Users/turing/dent", Repository: "dent"})
	send := func(rid, session, project string, output int64) {
		headers := agentHeaders(session, "")
		headers.Set("OpenAI-Project", project)
		in := call[RequestInterceptResponse](t, p, MethodRequestInterceptBefore, RequestInterceptRequest{RequestID: "client-" + rid, TraceID: rid, Model: "claude-opus-5-5", Headers: headers})
		pick := call[SchedulerPickResponse](t, p, MethodSchedulerPick, SchedulerPickRequest{Provider: "claude", Model: "claude-opus-5-5", Options: SchedulerOptions{Headers: in.Headers}, Candidates: []SchedulerAuthCandidate{{ID: "claude-turing@example.com.json", Provider: "claude"}}})
		call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "attempt-" + rid, TraceID: rid, Provider: "claude", Model: "claude-opus-5-5", AuthID: pick.AuthID, Detail: UsageDetail{OutputTokens: output}})
	}
	send("r1", "", "blueprint", 50)
	send("r2", "s1", "blueprint", 20)
	send("r3", "", "", 1)

	check := func(p *Plugin, when string) {
		t.Helper()
		for _, by := range []string{"project", "worktree"} {
			var rows []string
			for _, row := range usageOf(t, p, "today", by).Rows {
				rows = append(rows, fmt.Sprintf("%s %d", row.Label, row.Tokens.Output))
			}
			if got, want := strings.Join(rows, ", "), "blueprint 50, dent 20, Not recorded 1"; got != want {
				t.Fatalf("%s: by %s = %s, want %s", when, by, got, want)
			}
		}
	}
	check(p, "live")
	p.Shutdown()

	reloaded := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return now.Add(time.Minute) }})
	reloaded.Call(MethodPluginRegister, cfg)
	defer reloaded.Shutdown()
	call[ManagementRegistrationResponse](t, reloaded, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	check(reloaded, "read back from the log")
}

// proxyWithAdaTwice lists a Claude and a Codex account of one address, the
// Codex one disabled once off is set.
func proxyWithAdaTwice(off *atomic.Bool) HostFunc {
	return func(method string, _ []byte) ([]byte, error) {
		if method == MethodHostAuthList {
			return okEnvelope(HostAuthListResponse{Files: []HostAuthFileEntry{
				{ID: "claude-ada@example.com.json", AuthIndex: "a1", Type: "claude", Email: "ada@example.com"},
				{ID: "codex-ada@example.com-pro.json", AuthIndex: "c1", Type: "codex", Email: "ada@example.com", Disabled: off.Load()},
			}})
		}
		return okEnvelope(emptyResult)
	}
}

func TestUsageCountsARequestToAGPTModel(t *testing.T) {
	t.Parallel()
	var off atomic.Bool
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir())})
	load := func(at time.Time) *Plugin {
		p := New(Options{Name: "oneclaude", NoPoller: true, Host: proxyWithAdaTwice(&off), Now: func() time.Time { return at }})
		p.Call(MethodPluginRegister, cfg)
		call[ManagementRegistrationResponse](t, p, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
		if err := p.list(); err != nil {
			t.Fatal(err)
		}
		return p
	}
	p := load(testNow)
	sendRecord(t, p, sessionRecord{Session: "s1", Project: "/Users/turing/dent-design", Repository: "dent"})
	send(t, p, "r1", "s1", "", "claude-opus-5-6", []string{"claude-ada@example.com.json"}, nil, 200)
	sendGPT := func(rid, session, project string, failed UsageFailure, detail UsageDetail) {
		headers := agentHeaders(session, "")
		headers.Set("OpenAI-Project", project)
		in := call[RequestInterceptResponse](t, p, MethodRequestInterceptBefore, RequestInterceptRequest{RequestID: "client-" + rid, TraceID: rid, Model: "gpt-6.1-terra", Headers: headers})
		if len(in.Headers) != 0 || in.Body != nil || in.Terminate {
			t.Fatalf("a request to GPT went out changed: %+v", in)
		}
		call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "attempt-" + rid, TraceID: rid, Provider: "codex", Model: "gpt-6.1-terra", AuthID: "codex-ada@example.com-pro.json", Failed: failed.StatusCode != 0, Failure: failed, Detail: detail})
	}
	before, _ := json.Marshal(p.Status().Accounts)
	sendGPT("g1", "", "blueprint", UsageFailure{}, UsageDetail{InputTokens: 1000, OutputTokens: 50, CacheReadTokens: 700, CacheCreationTokens: 100})
	sendGPT("g2", "s1", "", UsageFailure{}, UsageDetail{InputTokens: 10, OutputTokens: 5})
	sendGPT("g3", "", "blueprint", UsageFailure{StatusCode: 500, Body: "broken"}, UsageDetail{})
	sendGPT("g4", "", "blueprint", UsageFailure{StatusCode: 401, Body: "signed out"}, UsageDetail{})
	if after, _ := json.Marshal(p.Status().Accounts); string(after) != string(before) || len(p.Status().Log) != 0 {
		t.Fatalf("requests to GPT changed the Claude account from %s to %s, with the log %+v", before, after, p.Status().Log)
	}

	check := func(p *Plugin, when string) {
		t.Helper()
		row := func(by, label string) UsageRow {
			t.Helper()
			for _, row := range usageOf(t, p, "today", by).Rows {
				if row.Label == label {
					return row
				}
			}
			t.Fatalf("%s: usage by %s has no row %q: %+v", when, by, label, usageOf(t, p, "today", by).Rows)
			return UsageRow{}
		}
		if got, want := row("project", "blueprint").Tokens, (model.Tokens{Input: 200, Output: 50, CacheRead: 700, CacheWrite: 100}); got != want {
			t.Fatalf("%s: blueprint used %+v, want %+v", when, got, want)
		}
		for by, label := range map[string]string{"model": "GPT-6.1 Terra", "account": "ada (Codex)"} {
			if got := row(by, label).Tokens.Output; got != 55 {
				t.Fatalf("%s: %s has %d output tokens, want 55", when, label, got)
			}
		}
		if got := row("worktree", "dent/dent-design").Tokens.Output; got < 5 {
			t.Fatalf("%s: dent/dent-design has %d output tokens, want the GPT request's 5", when, got)
		}
		requests := map[string]int{}
		for _, a := range p.History().Accounts {
			for _, h := range a.Hours {
				requests[a.Name+" "+a.AuthIndex] += h.Requests
			}
		}
		if requests["ada a1"] != 1 || requests["ada (Codex) c1"] != 4 {
			t.Fatalf("%s: requests by account = %v, want 1 of ada and 4 of ada (Codex)", when, requests)
		}
	}
	check(p, "live")
	off.Store(true)
	if err := p.list(); err != nil {
		t.Fatal(err)
	}
	if codex := p.Status().Codex; len(codex) != 0 {
		t.Fatalf("status shows a disabled Codex account: %+v", codex)
	}
	check(p, "with the Codex account off")
	p.Shutdown()

	reloaded := load(testNow.Add(time.Minute))
	defer reloaded.Shutdown()
	check(reloaded, "read back from the log")
}

func TestUsageKeepsNinetyDaysAndPricesALineWithoutItsModelAsItsFamilysNewest(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	var log bytes.Buffer
	for _, daysAgo := range []int{100, 20} {
		line, _ := json.Marshal(requestLine{At: testNow.AddDate(0, 0, -daysAgo), Family: "opus", Account: "0000beef", Outcome: "ok", Tokens: model.Tokens{Output: 1_000_000}})
		log.Write(append(line, '\n'))
	}
	if err := os.WriteFile(filepath.Join(dir, "requests.jsonl"), log.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + dir)})
	p := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return testNow }})
	p.Call(MethodPluginRegister, cfg)
	defer p.Shutdown()
	call[ManagementRegistrationResponse](t, p, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	table := usageOf(t, p, "quarter", "model")
	twentyDaysAgo := testNow.AddDate(0, 0, -20).In(time.Local).Format("2006-01-02")
	if len(table.Rows) != 1 || table.Rows[0].Label != "Opus 5.6" || math.Abs(costOf(table.Rows[0])-20) > 1e-9 {
		t.Fatalf("rows = %+v, want Opus 5.6 output at $20: the line 100 days old is past the 90 days kept", table.Rows)
	}
	byDay := usageOf(t, p, "month", "time")
	if len(byDay.Rows) != 1 || byDay.Rows[0].Label != testNow.AddDate(0, 0, -20).In(time.Local).Format("Jan 2") || byDay.Rows[0].Key != twentyDaysAgo || byDay.Total.Label != "All days" {
		t.Fatalf("by day = %+v", byDay)
	}
	if agents := usageOf(t, p, "month", "agent"); agents.Rows[0].Label != "Main sessions" {
		t.Fatalf("an old main-session line = %+v", agents.Rows)
	}
}

func TestALoadFillsInTheAgentAndProjectOfLinesLoggedBeforeOneclaudeRecordedThem(t *testing.T) {
	t.Parallel()
	root := claudeProjects(t)
	folder := filepath.Join(root, "-Users-turing-dotfiles")
	main := model.Tokens{Input: 2, Output: 5411, CacheRead: 66598, CacheWrite: 19897}
	review := model.Tokens{Input: 3, Output: 10, CacheRead: 100}
	unrecorded := model.Tokens{Input: 4301, Output: 71, CacheRead: 190961}
	assistant := func(at time.Time, message string, tokens model.Tokens) string {
		return fmt.Sprintf(`{"type":"assistant","message":{"model":"claude-sonnet-5-5-20261001","id":"%s","usage":{"input_tokens":%d,"cache_creation_input_tokens":%d,"cache_read_input_tokens":%d,"output_tokens":%d}},"timestamp":"%s"}`+"\n",
			message, tokens.Input, tokens.CacheWrite, tokens.CacheRead, tokens.Output, at.UTC().Format(time.RFC3339Nano))
	}
	at := testNow.Add(-2 * time.Hour)
	appendTo(t, filepath.Join(folder, "s1.jsonl"), assistant(at.Add(-2*time.Second), "msg_main", main)+assistant(at.Add(-time.Second), "msg_main", main))
	appendTo(t, filepath.Join(folder, "s1", "subagents", "agent-a7.jsonl"), assistant(at.Add(time.Minute), "msg_review", review))

	dir := t.TempDir()
	var log bytes.Buffer
	for _, line := range []requestLine{
		{At: at, Family: "opus", Account: "0000beef", Subagent: false, Outcome: "ok", Tokens: main},
		{At: at.Add(time.Minute), Family: "opus", Account: "0000beef", Subagent: false, Outcome: "ok", Tokens: review},
		{At: at.Add(2 * time.Minute), Family: "opus", Account: "0000beef", Subagent: true, Outcome: "ok", Tokens: unrecorded},
		{At: at.Add(3 * time.Minute), Model: "claude-opus-5-5", Family: "opus", Account: "0000beef", Agent: "Explore", Subagent: true, Project: "cmod", Outcome: "ok", Tokens: unrecorded},
	} {
		raw, _ := json.Marshal(line)
		log.Write(append(raw, '\n'))
	}
	if err := os.WriteFile(filepath.Join(dir, "requests.jsonl"), log.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	load := func() *Plugin { return loadWithTranscripts(t, root, dir) }
	p := load()
	agents := usageOf(t, p, "today", "agent")
	p.Shutdown()
	labels := map[string]string{}
	for _, row := range agents.Rows {
		labels[row.Label] = row.Key
	}
	if len(agents.Rows) != 4 || labels["Main sessions"] != "main" || labels["code-reviewer"] != "code-reviewer" || labels["Explore"] != "Explore" || labels["Not recorded"] != "" {
		t.Fatalf("by agent = %+v, want the old main and code-reviewer lines filled in, and the line no transcript records still Not recorded", agents.Rows)
	}

	filled := linesIn(t, filepath.Join(dir, "requests.jsonl"))
	if len(filled) != 4 {
		t.Fatalf("log holds %d lines, want 4", len(filled))
	}
	if l := filled[0]; l.Model != "claude-sonnet-5-5" || l.Subagent || l.Project != "dotfiles" {
		t.Fatalf("main line = %+v", l)
	}
	if l := filled[1]; l.Model != "claude-sonnet-5-5" || !l.Subagent || l.Agent != "code-reviewer" || l.Project != "dotfiles" {
		t.Fatalf("subagent line = %+v, want the code-reviewer the old log called a main session", l)
	}
	if l := filled[2]; l.Model != "claude-opus-5-6" || l.Agent != "" || l.Project != "" {
		t.Fatalf("unrecorded line = %+v, want its family's newest model so no load looks again", l)
	}
	if l := filled[3]; l.Agent != "Explore" || l.Project != "cmod" {
		t.Fatalf("a recorded line = %+v, want it untouched", l)
	}

	again := load()
	defer again.Shutdown()
	if after := usageOf(t, again, "today", "agent"); len(after.Rows) != 4 {
		t.Fatalf("a second load = %+v", after.Rows)
	}
}

// proxyWithCodex answers the host calls a usage poll makes, for a proxy that
// holds one Codex account and no Claude account.
func proxyWithCodex(t *testing.T) HostFunc {
	return func(method string, payload []byte) ([]byte, error) {
		switch method {
		case MethodHostAuthList:
			return okEnvelope(HostAuthListResponse{Files: []HostAuthFileEntry{{ID: "codex-ada.json", AuthIndex: "c1", Type: "codex", Email: "ada@example.com"}}})
		case MethodHostAuthGet:
			return okEnvelope(HostAuthGetResponse{AuthIndex: "c1", JSON: json.RawMessage(`{"access_token":"codex-token","account_id":"chatgpt-account"}`)})
		case MethodHostHTTPDo:
			var req HostHTTPRequest
			_ = json.Unmarshal(payload, &req)
			if req.URL != codexUsageURL || req.Headers.Get("Authorization") != "Bearer codex-token" || req.Headers.Get("Chatgpt-Account-Id") != "chatgpt-account" {
				t.Errorf("usage request = %s %v", req.URL, req.Headers)
				return okEnvelope(HostHTTPResponse{StatusCode: http.StatusBadRequest})
			}
			body := fmt.Sprintf(`{"rate_limit":{"allowed":true,"primary_window":{"used_percent":23,"limit_window_seconds":604800,"reset_at":%d}}}`, testNow.Add(50*time.Hour).Unix())
			return okEnvelope(HostHTTPResponse{StatusCode: http.StatusOK, Body: []byte(body)})
		}
		return okEnvelope(emptyResult)
	}
}

func TestASignedOutAccountShowsUntilItAnswersAgainAndLogsOnce(t *testing.T) {
	t.Parallel()
	host := func(method string, payload []byte) ([]byte, error) {
		switch method {
		case MethodHostAuthList:
			return okEnvelope(HostAuthListResponse{Files: []HostAuthFileEntry{{ID: "claude-ada@x.json", AuthIndex: "a1", Type: "claude", Email: "ada@x"}}})
		case MethodHostAuthGet:
			return okEnvelope(HostAuthGetResponse{AuthIndex: "a1", JSON: json.RawMessage(`{"access_token":"expired"}`)})
		case MethodHostHTTPDo:
			return okEnvelope(HostHTTPResponse{StatusCode: http.StatusUnauthorized})
		}
		return okEnvelope(emptyResult)
	}
	p := New(Options{Name: "oneclaude", NoPoller: true, Host: host, Now: func() time.Time { return testNow }})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir())})
	p.Call(MethodPluginRegister, cfg)
	defer p.Shutdown()
	if err := p.list(); err != nil {
		t.Fatal(err)
	}
	p.refreshOne(testNow)
	p.failedAt = map[string]time.Time{}
	p.refreshOne(testNow)
	st := p.Status()
	if !st.Accounts[0].SignedOut || len(st.Log) != 1 || st.Log[0].Text != "Anthropic rejected ada's login (401)." {
		t.Fatalf("account = %+v, log = %+v, want ada signed out and logged once", st.Accounts[0], st.Log)
	}
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "back", Provider: "claude", Model: "claude-opus-5-5", AuthID: "claude-ada@x.json"})
	if p.Status().Accounts[0].SignedOut {
		t.Fatal("ada answered, want signed in")
	}
}

func TestRetryClearsTheBlocksAndBringsBackARefusedAccountWithOneAsk(t *testing.T) {
	t.Parallel()
	var mu sync.Mutex
	var reset []string
	asks := 0
	asking, answer := make(chan struct{}, 1), make(chan struct{})
	host := func(method string, payload []byte) ([]byte, error) {
		switch method {
		case MethodHostAuthList:
			return okEnvelope(HostAuthListResponse{Files: []HostAuthFileEntry{{ID: "claude-ada@x.json", AuthIndex: "a1", Type: "claude", Email: "ada@x"}}})
		case MethodHostAuthGet:
			return okEnvelope(HostAuthGetResponse{AuthIndex: "a1", JSON: json.RawMessage(`{"access_token":"paid"}`)})
		case MethodHostRoutingResetCooldown:
			var req HostRoutingResetCooldownRequest
			_ = json.Unmarshal(payload, &req)
			mu.Lock()
			reset = append(reset, req.AuthIndex)
			mu.Unlock()
		case MethodHostHTTPDo:
			mu.Lock()
			asks++
			mu.Unlock()
			asking <- struct{}{}
			<-answer
			return okEnvelope(HostHTTPResponse{StatusCode: http.StatusOK, Body: []byte(`{}`)})
		}
		return okEnvelope(emptyResult)
	}
	p := New(Options{Name: "oneclaude", NoPoller: true, Host: host, Now: func() time.Time { return testNow }})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir())})
	p.Call(MethodPluginRegister, cfg)
	defer p.Shutdown()
	if err := p.list(); err != nil {
		t.Fatal(err)
	}
	reason := "OAuth authentication is currently not allowed for this organization."
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "refused", Provider: "claude", Model: "claude-opus-5-5", AuthID: "claude-ada@x.json", Failed: true, Failure: UsageFailure{StatusCode: http.StatusForbidden, Body: `{"type":"error","error":{"type":"permission_error","message":"` + reason + `"}}`}})
	call[ManagementRegistrationResponse](t, p, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	retry := func(body string) int {
		return call[ManagementResponse](t, p, MethodManagementHandle, ManagementRequest{Method: "POST", Path: "/v0/management/plugins/oneclaude/retry", Body: []byte(body)}).StatusCode
	}
	if got := retry(`{"auth_index":"nobody"}`); got != http.StatusNotFound {
		t.Fatalf("an unknown account = %d, want 404", got)
	}
	first := make(chan int)
	go func() { first <- retry(`{"auth_index":"a1"}`) }()
	<-asking
	if got := retry(`{"auth_index":"a1"}`); got != http.StatusOK {
		t.Fatalf("a retry while one runs = %d, want 200 at once", got)
	}
	close(answer)
	if got := <-first; got != http.StatusOK {
		t.Fatalf("retry = %d, want 200", got)
	}
	mu.Lock()
	defer mu.Unlock()
	if asks != 1 || !slices.Equal(reset, []string{"a1"}) {
		t.Fatalf("asks = %d, reset = %v, want one ask of Anthropic and ada's blocks cleared once", asks, reset)
	}
	st := p.Status()
	if st.Accounts[0].Refused != "" {
		t.Fatalf("ada = %+v, want accepted again", st.Accounts[0])
	}
	var texts []string
	for _, entry := range st.Log {
		texts = append(texts, entry.Text)
	}
	want := []string{"Anthropic refused ada's login (403): " + reason, "oneclaude retried ada on request.", "Anthropic accepted ada's login again."}
	if !slices.Equal(texts, want) {
		t.Fatalf("log = %q, want %q", texts, want)
	}
}

func TestARefusedAccountComesBackAtItsNextCheck(t *testing.T) {
	t.Parallel()
	refused := true
	host := func(method string, payload []byte) ([]byte, error) {
		switch method {
		case MethodHostAuthList:
			return okEnvelope(HostAuthListResponse{Files: []HostAuthFileEntry{{ID: "claude-ada@x.json", AuthIndex: "a1", Type: "claude", Email: "ada@x"}}})
		case MethodHostAuthGet:
			return okEnvelope(HostAuthGetResponse{AuthIndex: "a1", JSON: json.RawMessage(`{"access_token":"t"}`)})
		case MethodHostHTTPDo:
			if refused {
				return okEnvelope(HostHTTPResponse{StatusCode: http.StatusForbidden, Body: []byte(`{"type":"error","error":{"type":"permission_error","message":"OAuth authentication is currently not allowed for this organization."}}`)})
			}
			return okEnvelope(HostHTTPResponse{StatusCode: http.StatusOK, Body: []byte(`{}`)})
		}
		return okEnvelope(emptyResult)
	}
	p := New(Options{Name: "oneclaude", NoPoller: true, Host: host, Now: func() time.Time { return testNow }})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir())})
	p.Call(MethodPluginRegister, cfg)
	defer p.Shutdown()
	if err := p.list(); err != nil {
		t.Fatal(err)
	}
	p.mu.Lock()
	p.accounts["claude-ada@x.json"].Plan = "default_claude_max_20x"
	p.accounts["claude-ada@x.json"].PlanAt = testNow
	p.mu.Unlock()
	p.refreshOne(testNow)
	if p.Status().Accounts[0].Refused == "" {
		t.Fatal("ada answered 403, want refused")
	}
	refused = false
	p.refreshOne(testNow.Add(retryFailures - time.Second))
	if p.Status().Accounts[0].Refused == "" {
		t.Fatal("ada was checked again before its wait passed")
	}
	p.refreshOne(testNow.Add(retryFailures))
	if got := p.Status().Accounts[0].Refused; got != "" {
		t.Fatalf("ada = %q at its next check, want accepted again with no sign-in", got)
	}
}

func TestStatusShowsACodexAccountsWeeklyUsageApartFromThePool(t *testing.T) {
	t.Parallel()
	p := New(Options{Name: "oneclaude", Version: "test", NoPoller: true, Host: proxyWithCodex(t), Now: func() time.Time { return testNow }})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir()), SchemaVersion: 1})
	p.Call(MethodPluginRegister, cfg)
	defer p.Shutdown()
	if err := p.list(); err != nil {
		t.Fatal(err)
	}
	p.refreshOne(testNow)
	st := p.Status()
	if len(st.Codex) != 1 {
		t.Fatalf("codex = %+v", st.Codex)
	}
	codex := st.Codex[0]
	if codex.Name != "ada" || codex.AuthIndex != "c1" || !codex.Known || codex.Used != 0.23 || codex.ResetsAt == nil || !codex.ResetsAt.Equal(testNow.Add(50*time.Hour)) || codex.Empty {
		t.Fatalf("codex account = %+v", codex)
	}
	if st.Pool.Accounts != 0 || len(st.Accounts) != 0 {
		t.Fatalf("a Codex account joined the Claude pool: %+v", st.Pool)
	}
}

// statusAfter asks for status.json after a change, as the mod does, and
// sends the status once the plugin answers.
func statusAfter(t *testing.T, p *Plugin, change uint64) <-chan Status {
	t.Helper()
	call[ManagementRegistrationResponse](t, p, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	answered := make(chan Status, 1)
	go func() {
		payload, _ := json.Marshal(ManagementRequest{Method: "GET", Path: "/v0/resource/plugins/oneclaude/status.json", Query: url.Values{"after": {fmt.Sprint(change)}}})
		raw, _ := p.Call(MethodManagementHandle, payload)
		var resp ManagementResponse
		var st Status
		if unwrapEnvelope(raw, &resp) != nil || resp.StatusCode != http.StatusOK || json.Unmarshal(resp.Body, &st) != nil {
			t.Errorf("status.json?after=%d answered %d %s", change, resp.StatusCode, resp.Body)
		}
		answered <- st
	}()
	return answered
}

func TestTheLongPollAnswersAtTheNextChange(t *testing.T) {
	p := newTestPlugin(t, enabled)
	before := p.Status()
	answered := statusAfter(t, p, before.Change)
	select {
	case st := <-answered:
		t.Fatalf("status answered with no change: %+v", st)
	case <-time.After(200 * time.Millisecond):
	}
	send(t, p, "r1", "s1", "", "claude-opus-5-5", []string{"a@x.json"}, weekly(0.5, 48*time.Hour), http.StatusOK)
	select {
	case st := <-answered:
		if st.Change <= before.Change || st.Pool.Agents != 1 {
			t.Fatalf("got change %d with %d agents, want a change after %d with the new agent", st.Change, st.Pool.Agents, before.Change)
		}
	case <-time.After(time.Minute):
		t.Fatal("status did not answer the change")
	}
}

func TestTheLongPollAnswersAtItsDeclaredWait(t *testing.T) {
	p := newTestPlugin(t, enabled)
	p.changes.longest = 100 * time.Millisecond
	before := p.Status()
	if before.AnswersWithinMS != (100*time.Millisecond + answerTrip).Milliseconds() {
		t.Fatalf("answers_within_ms = %d, want the longest wait and the trip back", before.AnswersWithinMS)
	}
	asked := time.Now()
	select {
	case st := <-statusAfter(t, p, before.Change):
		if waited := time.Since(asked); waited < 100*time.Millisecond || st.Change != before.Change {
			t.Fatalf("answered after %v with change %d, want the same change after the longest wait", waited, st.Change)
		}
	case <-time.After(time.Minute):
		t.Fatal("status waited past its longest wait")
	}
}

func TestQuiesceAnswersEveryWaitingAsk(t *testing.T) {
	p := newTestPlugin(t, enabled)
	change := p.Status().Change
	first, second := statusAfter(t, p, change), statusAfter(t, p, change)
	time.Sleep(50 * time.Millisecond)
	call[struct{}](t, p, MethodPluginQuiesce, struct{}{})
	for _, answered := range []<-chan Status{first, second, statusAfter(t, p, change)} {
		select {
		case st := <-answered:
			if st.Change != 0 {
				t.Fatalf("a quiesced plugin answered with change %d, so its readers would ask it again at once", st.Change)
			}
		case <-time.After(time.Minute):
			t.Fatal("a waiting ask outlived the plugin's quiesce")
		}
	}
	call[RegisterResult](t, p, MethodPluginRegister, LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir())})
	select {
	case st := <-statusAfter(t, p, p.Status().Change):
		t.Fatalf("a plugin registered again after its quiesce answered at once, with change %d", st.Change)
	case <-time.After(100 * time.Millisecond):
	}
}

func TestARequestThatChangesNothingTheStatusShowsCountsNoChange(t *testing.T) {
	t.Parallel()
	var ticks atomic.Int64
	p := New(Options{Name: "oneclaude", NoPoller: true, Now: func() time.Time { return testNow.Add(time.Duration(ticks.Add(1)) * time.Millisecond) }})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir())})
	p.Call(MethodPluginRegister, cfg)
	defer p.Shutdown()
	loaded := p.Status().Change
	p.changed(false)
	if got := p.Status().Change; got != loaded {
		t.Fatalf("a poll that found the status as it was at the load counted a change: %d after %d", got, loaded)
	}
	send(t, p, "r1", "s1", "", "claude-opus-5-5", []string{"a@x.json"}, weekly(0.5, 48*time.Hour), http.StatusOK)
	before := p.Status().Change
	send(t, p, "r2", "s1", "", "claude-opus-5-5", []string{"a@x.json"}, weekly(0.5, 48*time.Hour), http.StatusOK)
	if got := p.Status().Change; got != before {
		t.Fatalf("a request that changed only when the account was read counted a change: %d after %d", got, before)
	}
	send(t, p, "r3", "s1", "", "claude-opus-5-5", []string{"a@x.json"}, weekly(0.51, 48*time.Hour), http.StatusOK)
	if got := p.Status().Change; got <= before {
		t.Fatalf("a request that moved the account's usage counted no change: %d after %d", got, before)
	}
}

func TestTwoCodexAccountsOfOneNameCountNoChangeWhileNothingChanges(t *testing.T) {
	t.Parallel()
	host := func(method string, _ []byte) ([]byte, error) {
		if method == MethodHostAuthList {
			return okEnvelope(HostAuthListResponse{Files: []HostAuthFileEntry{
				{ID: "codex-ada-plus.json", AuthIndex: "c1", Type: "codex", Email: "ada@example.com"},
				{ID: "codex-ada-team.json", AuthIndex: "c2", Type: "codex", Email: "ada@example.com"},
			}})
		}
		return okEnvelope(emptyResult)
	}
	p := New(Options{Name: "oneclaude", NoPoller: true, Host: host, Now: func() time.Time { return testNow }})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir())})
	p.Call(MethodPluginRegister, cfg)
	defer p.Shutdown()
	if err := p.list(); err != nil {
		t.Fatal(err)
	}
	p.mu.Lock()
	p.codex["codex-ada-team.json"].known = true
	p.codex["codex-ada-team.json"].weekly = model.Weekly{Used: 0.23, ResetsAt: testNow.Add(50 * time.Hour), ObservedAt: testNow}
	p.mu.Unlock()
	p.changed(false)
	before := p.Status().Change
	for range 100 {
		p.changed(false)
	}
	if got := p.Status().Change; got != before {
		t.Fatalf("100 requests that changed nothing counted %d changes", got-before)
	}
}

func TestOneAnswerPerMachineReadsEachBlocksChange(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	call[ManagementRegistrationResponse](t, p, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	reads := func(device string) bool {
		query := url.Values{}
		if device != "" {
			query.Set("device", device)
		}
		resp := call[ManagementResponse](t, p, MethodManagementHandle, ManagementRequest{Method: "GET", Path: "/v0/resource/plugins/oneclaude/status.json", Query: query})
		var st Status
		if err := json.Unmarshal(resp.Body, &st); err != nil {
			t.Fatal(err)
		}
		return st.ReadsBlocks
	}
	if got := []bool{reads("mac"), reads("mac"), reads("homeserver"), reads(""), reads("")}; !slices.Equal(got, []bool{true, false, true, true, true}) {
		t.Fatalf("reads_blocks = %v, want the first answer of each machine, and every answer that names none", got)
	}
	send(t, p, "r1", "s1", "", "claude-opus-5-5", []string{"a@x.json"}, nil, http.StatusTooManyRequests)
	if got := []bool{reads("mac"), reads("mac")}; !slices.Equal(got, []bool{true, false}) {
		t.Fatalf("reads_blocks after a blocks change = %v, want the first answer again", got)
	}
}

func TestOnlyAFailedRequestTheAnswerAfterOneOrARetryCountsABlocksChange(t *testing.T) {
	t.Parallel()
	host := func(method string, payload []byte) ([]byte, error) {
		if method == MethodHostAuthList {
			return okEnvelope(HostAuthListResponse{Files: []HostAuthFileEntry{{ID: "a@x.json", AuthIndex: "a1", Type: "claude", Email: "ada@x"}}})
		}
		return okEnvelope(emptyResult)
	}
	p := New(Options{Name: "oneclaude", NoPoller: true, Host: host, Now: func() time.Time { return testNow }})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir())})
	p.Call(MethodPluginRegister, cfg)
	defer p.Shutdown()
	if err := p.list(); err != nil {
		t.Fatal(err)
	}
	blocksChange := func() uint64 { return p.Status().BlocksChange }
	send(t, p, "r1", "s1", "", "claude-opus-5-5", []string{"a@x.json"}, weekly(0.5, 48*time.Hour), http.StatusOK)
	send(t, p, "r2", "s1", "", "claude-opus-5-5", []string{"a@x.json"}, weekly(0.5, 48*time.Hour), http.StatusOK)
	served := blocksChange()
	send(t, p, "r3", "s1", "", "claude-opus-5-5", []string{"a@x.json"}, weekly(0.5, 48*time.Hour), http.StatusOK)
	send(t, p, "r4", "s1", "", "claude-opus-5-5", []string{"a@x.json"}, nil, statusClientClosed)
	if got := blocksChange(); got != served {
		t.Fatalf("a served or dropped request counted a blocks change: %d after %d", got, served)
	}
	send(t, p, "r5", "s1", "", "claude-opus-5-5", []string{"a@x.json"}, nil, http.StatusTooManyRequests)
	throttled := blocksChange()
	if throttled <= served {
		t.Fatalf("a throttled request counted no blocks change: %d after %d", throttled, served)
	}
	send(t, p, "r6", "s1", "", "claude-opus-5-5", []string{"a@x.json"}, weekly(0.5, 48*time.Hour), http.StatusOK)
	answered := blocksChange()
	if answered <= throttled {
		t.Fatalf("the answer after a throttle counted no blocks change: %d after %d", answered, throttled)
	}
	call[ManagementRegistrationResponse](t, p, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	call[ManagementResponse](t, p, MethodManagementHandle, ManagementRequest{Method: "POST", Path: "/v0/management/plugins/oneclaude/retry", Body: []byte(`{"auth_index":"a1"}`)})
	if got := blocksChange(); got <= answered {
		t.Fatalf("a retry counted no blocks change: %d after %d", got, answered)
	}
}

func TestAFailedConnectionAndTheAnswerAfterItCountABlocksChange(t *testing.T) {
	t.Parallel()
	now, setNow := testClock()
	p := newClockedPlugin(t, enabled, now)
	blocksChange := func() uint64 { return p.Status().BlocksChange }
	at := func(seconds int, status int) uint64 {
		setNow(testNow.Add(time.Duration(seconds) * time.Second))
		send(t, p, fmt.Sprintf("r%d", seconds), "s1", "", "claude-opus-5-5", []string{"a@x.json"}, weekly(0.5, 48*time.Hour), status)
		return blocksChange()
	}
	served := at(1, http.StatusOK)
	unreached := at(2, 0)
	if unreached <= served {
		t.Fatalf("a failed connection counted no blocks change: %d after %d", unreached, served)
	}
	answered := at(3, http.StatusOK)
	if answered <= unreached {
		t.Fatalf("the answer after a failed connection counted no blocks change: %d after %d", answered, unreached)
	}
	if got := at(4, http.StatusOK); got != answered {
		t.Fatalf("a second answer counted a blocks change: %d after %d", got, answered)
	}
}

// writeCredential writes a Claude credential file as the proxy's login does.
func writeCredential(t *testing.T, path, token string) {
	t.Helper()
	email := strings.TrimSuffix(strings.TrimPrefix(filepath.Base(path), "claude-"), ".json")
	raw, _ := json.Marshal(map[string]string{"type": "claude", "email": email, "access_token": token})
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		t.Fatal(err)
	}
}

// credentialProxy answers the host calls for the Claude credential files in
// dir as the proxy does, and Anthropic takes only the token "signed-in". It
// counts the usage reads, and keeps the auth index of each credential whose
// blocks the plugin cleared. Like the proxy, which drops a removed file's
// credential only after it checked the file stays gone, it lists every file
// it ever listed. With late set, it leaves a new file out of the first list
// that finds it, as the proxy lists a new file only once its own watch, which
// the same file event wakes, read it.
type credentialProxy struct {
	dir     string
	late    bool
	mu      sync.Mutex
	listed  map[string]bool
	found   map[string]bool
	reads   int
	cleared []string
	saved   []string
}

func (c *credentialProxy) call(method string, payload []byte) ([]byte, error) {
	switch method {
	case MethodHostAuthList:
		entries, _ := os.ReadDir(c.dir)
		c.mu.Lock()
		if c.listed == nil {
			c.listed, c.found = map[string]bool{}, map[string]bool{}
		}
		for _, entry := range entries {
			if c.late && !c.found[entry.Name()] {
				c.found[entry.Name()] = true
				continue
			}
			c.listed[entry.Name()] = true
		}
		var files []HostAuthFileEntry
		for name := range c.listed {
			files = append(files, HostAuthFileEntry{ID: name, AuthIndex: name, Type: "claude", Email: strings.TrimSuffix(strings.TrimPrefix(name, "claude-"), ".json"), Path: filepath.Join(c.dir, name)})
		}
		c.mu.Unlock()
		return okEnvelope(HostAuthListResponse{Files: files})
	case MethodHostAuthGet:
		var req HostAuthGetRequest
		_ = json.Unmarshal(payload, &req)
		raw, err := os.ReadFile(filepath.Join(c.dir, req.AuthIndex))
		if err != nil {
			return nil, err
		}
		return okEnvelope(HostAuthGetResponse{AuthIndex: req.AuthIndex, JSON: raw})
	case MethodHostAuthSave:
		var req HostAuthSaveRequest
		_ = json.Unmarshal(payload, &req)
		if err := os.WriteFile(filepath.Join(c.dir, req.Name), req.JSON, 0o600); err != nil {
			return nil, err
		}
		c.mu.Lock()
		c.saved = append(c.saved, req.Name)
		c.mu.Unlock()
	case MethodHostRoutingResetCooldown:
		var req HostRoutingResetCooldownRequest
		_ = json.Unmarshal(payload, &req)
		c.mu.Lock()
		c.cleared = append(c.cleared, req.AuthIndex)
		c.mu.Unlock()
	case MethodHostHTTPDo:
		var req HostHTTPRequest
		_ = json.Unmarshal(payload, &req)
		c.mu.Lock()
		c.reads++
		c.mu.Unlock()
		if req.Headers.Get("Authorization") != "Bearer signed-in" {
			return okEnvelope(HostHTTPResponse{StatusCode: http.StatusUnauthorized})
		}
		body := fmt.Sprintf(`{"seven_day":{"utilization":40,"resets_at":%q}}`, testNow.Add(48*time.Hour).Format(time.RFC3339))
		return okEnvelope(HostHTTPResponse{StatusCode: http.StatusOK, Body: []byte(body)})
	}
	return okEnvelope(emptyResult)
}

func (c *credentialProxy) counts() (reads int, cleared []string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.reads, slices.Clone(c.cleared)
}

// newCredentialPlugin loads the plugin with dir as its auth-dir, as
// oneclaude install sets it.
func newCredentialPlugin(t *testing.T, dir string) (*Plugin, *credentialProxy) {
	t.Helper()
	return newClockedCredentialPlugin(t, dir, func() time.Time { return testNow })
}

func newClockedCredentialPlugin(t *testing.T, dir string, now func() time.Time) (*Plugin, *credentialProxy) {
	t.Helper()
	proxy := &credentialProxy{dir: dir}
	p := New(Options{Name: "oneclaude", NoPoller: true, Host: proxy.call, Now: now})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir() + "\nauth-dir: " + dir)})
	p.Call(MethodPluginRegister, cfg)
	t.Cleanup(p.Shutdown)
	if err := p.list(); err != nil {
		t.Fatal(err)
	}
	return p, proxy
}

// statusUntil asks for status.json after each change, as the mod does, until
// the status shows what done looks for or a minute is up, which only a hang
// reaches.
func statusUntil(t *testing.T, p *Plugin, done func(Status) bool) (Status, time.Duration) {
	t.Helper()
	asked := time.Now()
	limit := time.After(time.Minute)
	st := p.Status()
	for !done(st) {
		select {
		case st = <-statusAfter(t, p, st.Change):
		case <-limit:
			t.Fatalf("the status did not change within a minute: %+v", st)
		}
	}
	return st, time.Since(asked)
}

func TestARewrittenCredentialSignsItsAccountInWithNoPollDue(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "claude-ada@x.json")
	writeCredential(t, path, "expired")
	p, _ := newCredentialPlugin(t, dir)
	p.refreshOne(testNow)
	if st := p.Status(); !st.Accounts[0].SignedOut {
		t.Fatalf("ada = %+v, want signed out after Anthropic rejected her login", st.Accounts[0])
	}
	writeCredential(t, path, "signed-in")
	st, took := statusUntil(t, p, func(st Status) bool { return !st.Accounts[0].SignedOut && st.Accounts[0].Known })
	if !st.Accounts[0].Known || st.Accounts[0].Used != 0.4 {
		t.Fatalf("ada = %+v, want her usage read with the new login", st.Accounts[0])
	}
	if last := st.Log[len(st.Log)-1]; last.Text != "Anthropic accepted ada's login again." {
		t.Fatalf("log = %+v, want the new login logged", st.Log)
	}
	t.Logf("signed in %v after the file was written", took)
}

func TestANewLoginJoinsThePoolThoughTheProxyListsItOnlyAfterItsOwnWatch(t *testing.T) {
	dir := t.TempDir()
	p, proxy := newCredentialPlugin(t, dir)
	proxy.mu.Lock()
	proxy.late = true
	proxy.mu.Unlock()
	writeCredential(t, filepath.Join(dir, "claude-ada@x.json"), "signed-in")
	st, took := statusUntil(t, p, func(st Status) bool { return len(st.Accounts) == 1 && st.Accounts[0].Known })
	if st.Accounts[0].Name != "ada" {
		t.Fatalf("accounts = %+v, want ada, read with her new login", st.Accounts)
	}
	t.Logf("ada joined %v after her login file was written", took)
}

// TestTheWatchShowsASignInWithinASecond runs the watch on synctest's clock,
// which moves only while the plugin itself waits, so a slow machine adds
// nothing to the time it measures.
func TestTheWatchShowsASignInWithinASecond(t *testing.T) {
	for what, before := range map[string]string{"a new login": "", "a rewritten login": "expired"} {
		t.Run(what, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				dir := t.TempDir()
				path := filepath.Join(dir, "claude-ada@x.json")
				if before != "" {
					writeCredential(t, path, before)
				}
				p, proxy := newCredentialPlugin(t, "")
				proxy.dir, proxy.late = dir, before == ""
				if err := p.list(); err != nil {
					t.Fatal(err)
				}
				p.refreshOne(testNow)
				if st := p.Status(); len(st.Accounts) > 0 && !st.Accounts[0].SignedOut {
					t.Fatalf("ada = %+v, want signed out before the sign-in", st.Accounts[0])
				}
				watcher := &fsnotify.Watcher{Events: make(chan fsnotify.Event), Errors: make(chan error)}
				stop := make(chan struct{})
				go p.watchLoop(watcher, stop)
				// The watch still saves the sign-in once the status shows it, so the
				// folders stay until it is done.
				defer synctest.Wait()
				defer close(stop)

				writeCredential(t, path, "signed-in")
				asked := time.Now()
				watcher.Events <- fsnotify.Event{Name: path, Op: fsnotify.Write}
				for {
					if st := p.Status(); len(st.Accounts) == 1 && !st.Accounts[0].SignedOut && st.Accounts[0].Known {
						break
					}
					if time.Since(asked) > time.Second {
						t.Fatalf("the plugin still waits a second after the sign-in: %+v", p.Status().Accounts)
					}
					time.Sleep(time.Millisecond)
				}
				t.Logf("the plugin waited %v before the sign-in showed", time.Since(asked))
			})
		})
	}
}

func TestARemovedCredentialDropsItsAccount(t *testing.T) {
	dir := t.TempDir()
	writeCredential(t, filepath.Join(dir, "claude-ada@x.json"), "signed-in")
	writeCredential(t, filepath.Join(dir, "claude-bob@x.json"), "signed-in")
	p, _ := newCredentialPlugin(t, dir)
	if got := len(p.Status().Accounts); got != 2 {
		t.Fatalf("%d accounts, want ada and bob", got)
	}
	if err := os.Remove(filepath.Join(dir, "claude-ada@x.json")); err != nil {
		t.Fatal(err)
	}
	st, _ := statusUntil(t, p, func(st Status) bool { return len(st.Accounts) == 1 })
	if st.Accounts[0].Name != "bob" {
		t.Fatalf("accounts = %+v, want only bob", st.Accounts)
	}
}

func TestARewrittenLoginClearsItsAccountsBlocksBeforeTheBlocksChange(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "claude-ada@x.json")
	writeCredential(t, path, "expired")
	p, proxy := newCredentialPlugin(t, dir)
	p.refreshOne(testNow)
	before := p.Status()
	answered := statusAfter(t, p, before.Change)
	writeCredential(t, path, "signed-in")
	select {
	case st := <-answered:
		_, cleared := proxy.counts()
		if st.BlocksChange <= before.BlocksChange || !slices.Equal(cleared, []string{"claude-ada@x.json"}) {
			t.Fatalf("blocks change %d after %d with %v cleared, want ada's blocks cleared before the blocks change a session reads", st.BlocksChange, before.BlocksChange, cleared)
		}
	case <-time.After(time.Minute):
		t.Fatal("the rewrite woke no waiting status ask within a minute")
	}
}

func TestAWriteThatFiresCreateThenWriteGivesOneUsageReadAndOneBlocksChange(t *testing.T) {
	dir := t.TempDir()
	p, proxy := newCredentialPlugin(t, dir)
	before := p.Status()
	file, err := os.Create(filepath.Join(dir, "claude-ada@x.json"))
	if err != nil {
		t.Fatal(err)
	}
	time.Sleep(50 * time.Millisecond)
	if _, err := file.WriteString(`{"type":"claude","email":"ada@x","access_token":"expired"}`); err != nil {
		t.Fatal(err)
	}
	file.Close()
	statusUntil(t, p, func(st Status) bool { return len(st.Accounts) == 1 && st.Accounts[0].SignedOut })
	time.Sleep(300 * time.Millisecond)
	reads, _ := proxy.counts()
	if got := p.Status().BlocksChange - before.BlocksChange; reads != 1 || got != 1 {
		t.Fatalf("%d usage reads and %d blocks changes for one new file, want one of each", reads, got)
	}
}

func TestThePluginWatchesTheCredentialFolderItsSettingNamesFromLoad(t *testing.T) {
	dir := t.TempDir()
	proxy := &credentialProxy{dir: dir}
	p := New(Options{Name: "oneclaude", NoPoller: true, Host: proxy.call, Now: func() time.Time { return testNow }})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir() + "\nauth-dir: " + dir)})
	p.Call(MethodPluginRegister, cfg)
	t.Cleanup(p.Shutdown)
	writeCredential(t, filepath.Join(dir, "claude-ada@x.json"), "signed-in")
	st, _ := statusUntil(t, p, func(st Status) bool { return len(st.Accounts) == 1 && st.Accounts[0].Known })
	if st.Accounts[0].Name != "ada" {
		t.Fatalf("accounts = %+v, want ada, the pool's first login, read with no list before it", st.Accounts)
	}
}

// rejectRequest sends the usage record of a request Anthropic answered 401 on
// account, as the proxy reports the attempt before it refreshes the login.
func rejectRequest(t *testing.T, p *Plugin, rid, account string) {
	t.Helper()
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: rid, Provider: "claude", Model: "claude-opus-5-5", AuthID: account, Failed: true, Failure: UsageFailure{StatusCode: http.StatusUnauthorized}})
}

func TestARequestRejectedWhileTheProxyRefreshesTheLoginNeverSignsItsAccountOut(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "claude-ada@x.json")
	writeCredential(t, path, "expired")
	p, _ := newCredentialPlugin(t, dir)
	rejectRequest(t, p, "r1", "claude-ada@x.json")
	if st := p.Status(); st.Accounts[0].SignedOut || len(st.Log) != 0 {
		t.Fatalf("ada = %+v, log = %+v, want her signed in while the proxy refreshes her login", st.Accounts[0], st.Log)
	}
	writeCredential(t, path, "signed-in")
	st, _ := statusUntil(t, p, func(st Status) bool { return st.Accounts[0].Known })
	if st.Accounts[0].SignedOut || len(st.Log) != 0 {
		t.Fatalf("ada = %+v, log = %+v, want her read with the refreshed login, never signed out", st.Accounts[0], st.Log)
	}
	p.checkDoubted(testNow)
	if st := p.Status(); st.Accounts[0].SignedOut || len(st.Log) != 0 {
		t.Fatalf("ada = %+v, log = %+v, want her still signed in at the next tick", st.Accounts[0], st.Log)
	}
}

func TestARequestRejectedWithALoginNothingRenewsSignsItsAccountOutAtTheNextTick(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	writeCredential(t, filepath.Join(dir, "claude-ada@x.json"), "expired")
	p, _ := newCredentialPlugin(t, dir)
	rejectRequest(t, p, "r1", "claude-ada@x.json")
	rejectRequest(t, p, "r2", "claude-ada@x.json")
	p.checkDoubted(testNow)
	st := p.Status()
	if !st.Accounts[0].SignedOut || len(st.Log) != 1 || st.Log[0].Text != "Anthropic rejected ada's login (401)." {
		t.Fatalf("ada = %+v, log = %+v, want her signed out and logged once", st.Accounts[0], st.Log)
	}
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "r3", Provider: "claude", Model: "claude-opus-5-5", AuthID: "claude-ada@x.json"})
	if st := p.Status(); st.Accounts[0].SignedOut || len(st.Log) != 2 || st.Log[1].Text != "Anthropic accepted ada's login again." {
		t.Fatalf("ada = %+v, log = %+v, want her signed in and logged", st.Accounts[0], st.Log)
	}
}

// writeLogin writes a Claude login that runs out at expires, holding
// refreshToken when it is not empty, as a login the proxy renews does.
func writeLogin(t *testing.T, path string, expires time.Time, refreshToken string) {
	t.Helper()
	email := strings.TrimSuffix(strings.TrimPrefix(filepath.Base(path), "claude-"), ".json")
	file := map[string]string{"type": "claude", "email": email, "access_token": "signed-in", "expired": expires.Format(time.RFC3339)}
	if refreshToken != "" {
		file["refresh_token"] = refreshToken
	}
	writeJSON(t, path, file)
}

// answerRequest sends the usage record of a request Anthropic answered on
// account.
func answerRequest(t *testing.T, p *Plugin, rid, account string) {
	t.Helper()
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: rid, Provider: "claude", Model: "claude-opus-5-5", AuthID: account})
}

// failConnection sends the usage record of a request that got no answer.
func failConnection(t *testing.T, p *Plugin, rid, account string) {
	t.Helper()
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: rid, Provider: "claude", Model: "claude-opus-5-5", AuthID: account, Failed: true, Failure: UsageFailure{Body: `Post "https://api.anthropic.com/v1/messages": EOF`}})
}

func logTexts(st Status) []string {
	var texts []string
	for _, e := range st.Log {
		texts = append(texts, e.Text)
	}
	return texts
}

// checked is when the renewal tests check, networkProof after testNow.
var checked = testNow.Add(networkProof)

// overdue is when a login runs out whose renewal was due late before checked.
func overdue(late time.Duration) time.Time {
	return checked.Add(renewLead - late)
}

// answeredThroughout has Anthropic answer at testNow and at checked, and
// leaves the clock at checked.
func answeredThroughout(t *testing.T, p *Plugin, set func(time.Time)) {
	t.Helper()
	answerRequest(t, p, "first", "claude-ada@x.json")
	set(checked)
	answerRequest(t, p, "last", "claude-ada@x.json")
}

func TestALoginTheProxyCantRenewForAnHourShowsWhenItRunsOutUntilANewLogin(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "claude-ada@x.json")
	expires := overdue(renewGrace + time.Minute)
	writeLogin(t, path, expires, "refresh-1")
	now, set := testClock()
	p, _ := newClockedCredentialPlugin(t, dir, now)
	answeredThroughout(t, p, set)
	p.checkRenewals(checked)
	p.checkRenewals(checked)
	st := p.Status()
	if at := st.Accounts[0].SignsOutAt; at == nil || !at.Equal(expires) || st.Accounts[0].SignedOut {
		t.Fatalf("ada = %+v, want her signing out when her login runs out", st.Accounts[0])
	}
	if want := []string{"The proxy couldn't renew ada's login for an hour. Sign in again before it runs out."}; !slices.Equal(logTexts(st), want) {
		t.Fatalf("log = %q, want %q", logTexts(st), want)
	}
	failConnection(t, p, "dropped", "claude-ada@x.json")
	p.checkRenewals(checked)
	if p.Status().Accounts[0].SignsOutAt == nil {
		t.Fatal("ada's warning went away at a failed connection, want it kept until her login changes")
	}
	writeLogin(t, path, checked.Add(8*time.Hour), "refresh-2")
	st, _ = statusUntil(t, p, func(st Status) bool { return st.Accounts[0].SignsOutAt == nil })
	if last := st.Log[len(st.Log)-1]; last.Text != "ada's login is renewed." {
		t.Fatalf("log = %+v, want her new login logged", st.Log)
	}
}

func TestALoginTheProxyCouldntRenewSignsOutWhenItRunsOut(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	writeLogin(t, filepath.Join(dir, "claude-ada@x.json"), checked.Add(-time.Minute), "refresh-1")
	now, set := testClock()
	p, _ := newClockedCredentialPlugin(t, dir, now)
	answeredThroughout(t, p, set)
	p.checkRenewals(checked)
	if ada := p.Status().Accounts[0]; !ada.SignedOut || ada.SignsOutAt != nil {
		t.Fatalf("ada = %+v, want her signed out once her login ran out", ada)
	}
}

// TestARenewalThatCanStillSucceedWarnsOfNothing holds each way the proxy's
// renewal fails and then works on its own: the outages of the exit node
// devbox reaches Anthropic through failed every login's renewal for up to 3
// hours, and each renewed once it was back.
func TestARenewalThatCanStillSucceedWarnsOfNothing(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name         string
		late         time.Duration
		refreshToken string
		traffic      func(t *testing.T, p *Plugin, set func(time.Time))
	}{
		{"due under an hour ago", renewGrace - time.Minute, "refresh-1", answeredThroughout},
		{"no answer from Anthropic", renewGrace + time.Minute, "refresh-1", func(t *testing.T, p *Plugin, set func(time.Time)) { set(checked) }},
		{"Anthropic answering again for under 10 minutes", renewGrace + time.Minute, "refresh-1", func(t *testing.T, p *Plugin, set func(time.Time)) {
			failConnection(t, p, "dropped", "claude-ada@x.json")
			set(checked.Add(-time.Minute))
			answerRequest(t, p, "back", "claude-ada@x.json")
			set(checked)
			answerRequest(t, p, "last", "claude-ada@x.json")
		}},
		{"a connection failed since Anthropic answered", renewGrace + time.Minute, "refresh-1", func(t *testing.T, p *Plugin, set func(time.Time)) {
			answeredThroughout(t, p, set)
			failConnection(t, p, "dropped", "claude-ada@x.json")
		}},
		{"no answer for the last 10 minutes", renewGrace + time.Minute, "refresh-1", func(t *testing.T, p *Plugin, set func(time.Time)) {
			answerRequest(t, p, "first", "claude-ada@x.json")
			set(checked)
		}},
		{"a copy of Claude Code's login, which Claude Code renews", renewGrace + time.Minute, "", answeredThroughout},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			dir := t.TempDir()
			writeLogin(t, filepath.Join(dir, "claude-ada@x.json"), overdue(c.late), c.refreshToken)
			now, set := testClock()
			p, _ := newClockedCredentialPlugin(t, dir, now)
			c.traffic(t, p, set)
			p.checkRenewals(checked)
			if ada := p.Status().Accounts[0]; ada.SignsOutAt != nil || ada.SignedOut {
				t.Fatalf("ada = %+v, want no warning while the proxy can still renew her login", ada)
			}
		})
	}
}

func TestAnAccountAnthropicRefusesShowsWhyAndThePickSkipsIt(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	send(t, p, "r1", "s1", "", "claude-opus-5-5", []string{"ada.json"}, weekly(0.1, 24*time.Hour), http.StatusOK)
	send(t, p, "r2", "s2", "", "claude-opus-5-5", []string{"bob.json"}, weekly(0.5, 24*time.Hour), http.StatusOK)
	reason := "OAuth authentication is currently not allowed for this organization."
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "attempt-r3", TraceID: "r3", Provider: "claude", Model: "claude-opus-5-5", AuthID: "ada.json", Failed: true, Failure: UsageFailure{StatusCode: http.StatusForbidden, Body: `{"type":"error","error":{"type":"permission_error","message":"` + reason + `"}}`}})
	st := p.Status()
	if st.Accounts[0].Name != "ada" || st.Accounts[0].Refused != reason || st.Accounts[0].SignedOut {
		t.Fatalf("ada = %+v, want refused with Anthropic's reason", st.Accounts[0])
	}
	if last := st.Log[len(st.Log)-1]; last.Level != levelWarn || last.Text != "Anthropic refused ada's login (403): "+reason {
		t.Fatalf("log = %+v, want the refusal logged with its reason", st.Log)
	}
	both := []string{"ada.json", "bob.json"}
	if got, _ := send(t, p, "r4", "s1", "", "claude-opus-5-5", both, weekly(0.5, 24*time.Hour), http.StatusOK); got != "bob.json" {
		t.Fatalf("ada's conversation went to %s, want bob, as Anthropic refuses ada", got)
	}
	if got, _ := send(t, p, "r5", "s3", "", "claude-opus-5-5", both, weekly(0.5, 24*time.Hour), http.StatusOK); got != "bob.json" {
		t.Fatalf("a new conversation went to %s, want bob, as Anthropic refuses ada", got)
	}
}

// claudeCodeLoggedIn gives home a Claude Code logged in to ada's account,
// which keeps its tokens in .credentials.json, and keeps the test off the
// Claude Code login of whoever runs it.
func claudeCodeLoggedIn(t *testing.T, home, access, refresh string, expires time.Time) {
	t.Helper()
	t.Setenv("USER", "oneclaude-test")
	t.Setenv("CLAUDE_CONFIG_DIR", "")
	writeJSON(t, filepath.Join(home, ".claude.json"), map[string]any{"oauthAccount": map[string]string{"emailAddress": "ada@x", "accountUuid": "account-a", "organizationUuid": "organization-a"}})
	writeJSON(t, filepath.Join(home, ".claude", ".credentials.json"), map[string]any{"claudeAiOauth": map[string]any{"accessToken": access, "refreshToken": refresh, "expiresAt": expires.UnixMilli()}})
}

func writeJSON(t *testing.T, path string, content any) {
	t.Helper()
	raw, _ := json.Marshal(content)
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		t.Fatal(err)
	}
}

func readJSON(t *testing.T, path string) map[string]string {
	t.Helper()
	raw, _ := os.ReadFile(path)
	var file map[string]string
	if err := json.Unmarshal(raw, &file); err != nil {
		t.Fatal(err)
	}
	return file
}

func expiresAt(file map[string]string, want time.Time) bool {
	expired, err := time.Parse(time.RFC3339, file["expired"])
	return err == nil && expired.Equal(want)
}

// newFollowingPlugin loads the plugin with dir as its auth-dir and home as
// the home whose Claude Code login the copy follows.
func newFollowingPlugin(t *testing.T, dir, home string) (*Plugin, *credentialProxy) {
	t.Helper()
	proxy := &credentialProxy{dir: dir}
	p := New(Options{Name: "oneclaude", NoPoller: true, Host: proxy.call, Now: func() time.Time { return testNow }, Home: home})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir() + "\nauth-dir: " + dir)})
	p.Call(MethodPluginRegister, cfg)
	t.Cleanup(p.Shutdown)
	if err := p.list(); err != nil {
		t.Fatal(err)
	}
	return p, proxy
}

func (c *credentialProxy) savedNames() []string {
	c.mu.Lock()
	defer c.mu.Unlock()
	names := slices.Clone(c.saved)
	slices.Sort(names)
	return names
}

func TestTheCopyOfClaudeCodesLoginTakesItsNewTokenAndLeavesEveryOtherLogin(t *testing.T) {
	dir, home := t.TempDir(), t.TempDir()
	claudeCodeLoggedIn(t, home, "signed-in", "refresh-1", testNow.Add(time.Hour))
	ada := map[string]string{"type": "claude", "email": "ada@x", "access_token": "expired", "account_uuid": "account-a", "organization_uuid": "organization-a"}
	writeJSON(t, filepath.Join(dir, "claude-copy-ada@x.json"), ada)
	ada["refresh_token"] = "refresh-1"
	writeJSON(t, filepath.Join(dir, "claude-earlier-ada@x.json"), ada)
	ada["refresh_token"] = "the proxy's own"
	writeJSON(t, filepath.Join(dir, "claude-own-ada@x.json"), ada)
	writeJSON(t, filepath.Join(dir, "claude-bob@x.json"), map[string]string{"type": "claude", "email": "bob@x", "access_token": "expired", "account_uuid": "account-b", "organization_uuid": "organization-a"})
	own, _ := os.ReadFile(filepath.Join(dir, "claude-own-ada@x.json"))
	bob, _ := os.ReadFile(filepath.Join(dir, "claude-bob@x.json"))
	p, proxy := newFollowingPlugin(t, dir, home)

	p.followClaudeLogin(testNow)
	if got := proxy.savedNames(); !slices.Equal(got, []string{"claude-copy-ada@x.json", "claude-earlier-ada@x.json"}) {
		t.Fatalf("saved %v, want the copy and the earlier install's copy", got)
	}
	for _, name := range []string{"claude-copy-ada@x.json", "claude-earlier-ada@x.json"} {
		file := readJSON(t, filepath.Join(dir, name))
		if token, held := file["refresh_token"]; held || file["access_token"] != "signed-in" || !expiresAt(file, testNow.Add(time.Hour)) || file["email"] != "ada@x" {
			t.Fatalf("%s = %v, want Claude Code's access token and expiry and no refresh token (holds %q)", name, file, token)
		}
	}
	if after, _ := os.ReadFile(filepath.Join(dir, "claude-own-ada@x.json")); !bytes.Equal(after, own) {
		t.Fatalf("the proxy's own login of ada changed: %s", after)
	}
	if after, _ := os.ReadFile(filepath.Join(dir, "claude-bob@x.json")); !bytes.Equal(after, bob) {
		t.Fatalf("bob's login changed: %s", after)
	}
	p.followClaudeLogin(testNow)
	if got := proxy.savedNames(); len(got) != 2 {
		t.Fatalf("saved %v, want nothing more while Claude Code's token stays the same", got)
	}
}

func TestACopySignedOutByA401TakesClaudeCodesTokenAtOnce(t *testing.T) {
	dir, home := t.TempDir(), t.TempDir()
	claudeCodeLoggedIn(t, home, "signed-in", "refresh-1", testNow.Add(time.Hour))
	writeJSON(t, filepath.Join(dir, "claude-ada@x.json"), map[string]string{"type": "claude", "email": "ada@x", "access_token": "expired", "account_uuid": "account-a", "organization_uuid": "organization-a"})
	p, _ := newFollowingPlugin(t, dir, home)
	p.refreshOne(testNow)
	st, took := statusUntil(t, p, func(st Status) bool {
		return len(st.Accounts) == 1 && !st.Accounts[0].SignedOut && st.Accounts[0].Known
	})
	if last := st.Log[len(st.Log)-1]; last.Text != "Anthropic accepted ada's login again." {
		t.Fatalf("log = %+v, want ada rejected, then accepted with Claude Code's token", st.Log)
	}
	t.Logf("signed in %v after the 401", took)
}

func TestSigningTheCopyInGivesThePoolALoginOfItsOwnThatNoLongerFollows(t *testing.T) {
	dir, home := t.TempDir(), t.TempDir()
	path := filepath.Join(dir, "claude-ada@x.json")
	claudeCodeLoggedIn(t, home, "expired", "refresh-1", testNow.Add(-time.Minute))
	writeJSON(t, path, map[string]string{"type": "claude", "email": "ada@x", "access_token": "expired", "account_uuid": "account-a", "organization_uuid": "organization-a"})
	p, proxy := newFollowingPlugin(t, dir, home)
	p.refreshOne(testNow)
	if st := p.Status(); !st.Accounts[0].SignedOut {
		t.Fatalf("ada = %+v, want the copy signed out while Claude Code's token is expired", st.Accounts[0])
	}

	writeJSON(t, path, map[string]string{"type": "claude", "email": "ada@x", "access_token": "signed-in", "refresh_token": "the pool's own", "account_uuid": "account-a", "organization_uuid": "organization-a"})
	statusUntil(t, p, func(st Status) bool { return !st.Accounts[0].SignedOut && st.Accounts[0].Known })
	signedIn, _ := os.ReadFile(path)
	claudeCodeLoggedIn(t, home, "refreshed", "refresh-2", testNow.Add(8*time.Hour))
	p.followClaudeLogin(testNow)
	if after, _ := os.ReadFile(path); !bytes.Equal(after, signedIn) || len(proxy.savedNames()) != 0 {
		t.Fatalf("the pool's own login of ada = %s after Claude Code refreshed, saved %v, want it left as [Sign in] wrote it", after, proxy.savedNames())
	}
}

// resettableAnthropic answers ada's usage readings with her week as used and
// the weekly reset Anthropic offers while offered, and spends it at a claim,
// which sets her week back to 0. It keeps each claim's address and body, and
// the auth index of each account whose blocks the plugin cleared.
type resettableAnthropic struct {
	mu      sync.Mutex
	used    float64
	offered bool
	reads   int
	claims  []HostHTTPRequest
	cleared []string
}

func (r *resettableAnthropic) call(method string, payload []byte) ([]byte, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	switch method {
	case MethodHostAuthList:
		return okEnvelope(HostAuthListResponse{Files: []HostAuthFileEntry{{ID: "claude-ada@x.json", AuthIndex: "a1", Type: "claude", Email: "ada@x"}}})
	case MethodHostAuthGet:
		return okEnvelope(HostAuthGetResponse{AuthIndex: "a1", JSON: json.RawMessage(`{"access_token":"t","organization_uuid":"org-1"}`)})
	case MethodHostRoutingResetCooldown:
		var req HostRoutingResetCooldownRequest
		_ = json.Unmarshal(payload, &req)
		r.cleared = append(r.cleared, req.AuthIndex)
	case MethodHostHTTPDo:
		var req HostHTTPRequest
		_ = json.Unmarshal(payload, &req)
		if req.Method == http.MethodPost {
			r.claims = append(r.claims, req)
			r.used, r.offered = 0, false
			return okEnvelope(HostHTTPResponse{StatusCode: http.StatusOK, Body: []byte(`{"result":"reset","reason":null,"reset":true,"resets_left":0}`)})
		}
		r.reads++
		grants := `[]`
		if r.offered {
			grants = `[{"id":"full-reset-2611","label":"One full limit reset (November 2026)","resets_left":1,"ends_at":"2026-12-10T22:00:00+00:00","clears":["seven_day"],"usable_now":true}]`
		}
		body := fmt.Sprintf(`{"seven_day":{"utilization":%g,"resets_at":%q},"cedar_ember":{"eligible":true,"grants":%s,"next_grant_id":"full-reset-2611"}}`, r.used*100, testNow.Add(3*24*time.Hour).Format(time.RFC3339), grants)
		return okEnvelope(HostHTTPResponse{StatusCode: http.StatusOK, Body: []byte(body)})
	}
	return okEnvelope(emptyResult)
}

func newResettablePlugin(t *testing.T, anthropic *resettableAnthropic) *Plugin {
	t.Helper()
	p := New(Options{Name: "oneclaude", NoPoller: true, Host: anthropic.call, Now: func() time.Time { return testNow }})
	cfg, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte("enabled: true\ndata-dir: " + t.TempDir())})
	p.Call(MethodPluginRegister, cfg)
	t.Cleanup(p.Shutdown)
	if err := p.list(); err != nil {
		t.Fatal(err)
	}
	p.mu.Lock()
	p.accounts["claude-ada@x.json"].Plan = "default_claude_max_20x"
	p.accounts["claude-ada@x.json"].PlanAt = testNow
	p.mu.Unlock()
	call[ManagementRegistrationResponse](t, p, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	return p
}

func TestASpentAccountIsReadEveryFiveMinutesSoAResetShowsAndClearsItsBlocks(t *testing.T) {
	t.Parallel()
	anthropic := &resettableAnthropic{used: 1}
	p := newResettablePlugin(t, anthropic)
	p.refreshOne(testNow)
	if st := p.Status(); !st.Accounts[0].Empty {
		t.Fatalf("ada = %+v, want her week spent", st.Accounts[0])
	}
	anthropic.mu.Lock()
	anthropic.used = 0
	anthropic.mu.Unlock()
	p.refreshOne(testNow.Add(spentPoll))
	if st := p.Status(); !st.Accounts[0].Empty || anthropic.reads != 1 {
		t.Fatalf("ada = %+v after %d reads, want no reading before 5 minutes passed", st.Accounts[0], anthropic.reads)
	}
	p.refreshOne(testNow.Add(spentPoll + time.Second))
	st := p.Status()
	if st.Accounts[0].Empty || st.Accounts[0].Used != 0 {
		t.Fatalf("ada = %+v, want her week back at 0 once 5 minutes passed", st.Accounts[0])
	}
	if texts := logTexts(st); !slices.Contains(texts, "ada's week was reset: it had used 100%.") || !slices.Equal(anthropic.cleared, []string{"a1"}) {
		t.Fatalf("log = %q, cleared = %v, want the reset logged and ada's blocks cleared", texts, anthropic.cleared)
	}
	p.refreshOne(testNow.Add(spentPoll + 10*time.Minute))
	if anthropic.reads != 2 {
		t.Fatalf("reads = %d, want an account with quota left read only every poll interval", anthropic.reads)
	}
}

func TestResetSpendsTheResetAnthropicOffersAndShowsTheWeekBackAtZero(t *testing.T) {
	t.Parallel()
	anthropic := &resettableAnthropic{used: 1, offered: true}
	p := newResettablePlugin(t, anthropic)
	p.refreshOne(testNow)
	want := usageReset("full-reset-2611", "One full limit reset (November 2026)", 1, time.Date(2026, 12, 10, 22, 0, 0, 0, time.UTC))
	if got := p.Status().Accounts[0].Reset; got == nil || *got != want {
		t.Fatalf("ada's reset = %+v, want %+v", got, want)
	}
	reset := func() ManagementResponse {
		return call[ManagementResponse](t, p, MethodManagementHandle, ManagementRequest{Method: "POST", Path: "/v0/management/plugins/oneclaude/reset", Body: []byte(`{"auth_index":"a1"}`)})
	}
	if got := reset(); got.StatusCode != http.StatusOK {
		t.Fatalf("reset = %d %s, want 200", got.StatusCode, got.Body)
	}
	if len(anthropic.claims) != 1 {
		t.Fatalf("claims = %+v, want one", anthropic.claims)
	}
	claim := anthropic.claims[0]
	var body struct{ Program, GrantID, RequestID string }
	_ = json.Unmarshal(bytes.ReplaceAll(claim.Body, []byte("_id"), []byte("ID")), &body)
	if claim.URL != "https://api.anthropic.com/api/organizations/org-1/reset_rate_limits" || body.Program != "cedar_ember" || body.GrantID != "full-reset-2611" || body.RequestID == "" || claim.Headers.Get("User-Agent") != claudeCodeAgent {
		t.Fatalf("claim = %s %s %v, want ada's organization, the offered grant and a request id, as Claude Code's /limit-reset sends", claim.URL, claim.Body, claim.Headers)
	}
	st := p.Status()
	if st.Accounts[0].Empty || st.Accounts[0].Used != 0 || st.Accounts[0].Reset != nil {
		t.Fatalf("ada = %+v, want her week back at 0 and no reset left", st.Accounts[0])
	}
	if texts := logTexts(st); !slices.Equal(texts[len(texts)-2:], []string{"oneclaude used a reset on ada on request: One full limit reset (November 2026).", "ada's week was reset: it had used 100%."}) {
		t.Fatalf("log = %q", texts)
	}
	if got := reset(); got.StatusCode != http.StatusConflict || !strings.Contains(string(got.Body), "offers no reset for ada") || len(anthropic.claims) != 1 {
		t.Fatalf("a second reset = %d %s, want 409 with nothing spent", got.StatusCode, got.Body)
	}
}

func usageReset(grant, label string, left int, expires time.Time) usage.Reset {
	return usage.Reset{Grant: grant, Label: label, Left: left, Expires: expires}
}
