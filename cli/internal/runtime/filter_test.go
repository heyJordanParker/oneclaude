package runtime

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// sendRecord posts a session's record to the plugin as the mod does, and
// answers the route's response.
func sendRecord(t *testing.T, p *Plugin, record sessionRecord) ManagementResponse {
	t.Helper()
	call[ManagementRegistrationResponse](t, p, MethodManagementRegister, ManagementRegistrationRequest{BasePath: "/v0/management", ResourceBasePath: "/v0/resource/plugins/oneclaude"})
	raw, _ := json.Marshal(record)
	return call[ManagementResponse](t, p, MethodManagementHandle, ManagementRequest{Method: "POST", Path: "/v0/management/plugins/oneclaude/session", Body: raw})
}

func addFilters(t *testing.T, p *Plugin, sessionID string, filters ...Filter) {
	t.Helper()
	if resp := sendRecord(t, p, sessionRecord{Session: sessionID, Project: "/Users/turing/dotfiles", Filters: filters}); resp.StatusCode != http.StatusOK {
		t.Fatalf("the record was refused: %d %s", resp.StatusCode, resp.Body)
	}
}

type posts struct {
	mu   sync.Mutex
	list []filterMessage
}

func (p *posts) all() []filterMessage {
	p.mu.Lock()
	defer p.mu.Unlock()
	return slices.Clone(p.list)
}

// filterServer answers each message with answer(the message), recording every
// message.
func filterServer(t *testing.T, answer func(filterMessage) any) (*httptest.Server, *posts) {
	t.Helper()
	got := &posts{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var message filterMessage
		_ = json.NewDecoder(r.Body).Decode(&message)
		got.mu.Lock()
		got.list = append(got.list, message)
		got.mu.Unlock()
		if out := answer(message); out != nil {
			_ = json.NewEncoder(w).Encode(out)
		}
	}))
	t.Cleanup(server.Close)
	return server, got
}

// hangingServer is a filter that answers its first posts, answered of them, and
// never the ones after, and the count of posts it got.
func hangingServer(t *testing.T, answered int32) (*httptest.Server, *atomic.Int32) {
	t.Helper()
	var calls atomic.Int32
	ended := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		if calls.Add(1) > answered {
			<-ended
		}
	}))
	t.Cleanup(func() { close(ended); server.Close() })
	return server, &calls
}

func interceptSession(t *testing.T, p *Plugin, sessionID, body string) RequestInterceptResponse {
	t.Helper()
	headers := agentHeaders(sessionID, "")
	headers.Set("Authorization", "Bearer proxy-key")
	headers.Set("Anthropic-Beta", "claude-code-20250219")
	return call[RequestInterceptResponse](t, p, MethodRequestInterceptBefore, RequestInterceptRequest{
		RequestID: "r1", TraceID: "t1", Model: "claude-opus-5-5", Headers: headers, Body: []byte(body),
		Metadata: map[string]any{"request_path": "/v1/messages"},
	})
}

func intercept(t *testing.T, p *Plugin, body string) RequestInterceptResponse {
	t.Helper()
	return interceptSession(t, p, "s1", body)
}

func TestFiltersRunInOrderOnTheSessionThatAddedThem(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	first, firstPosts := filterServer(t, func(filterMessage) any {
		return map[string]any{"body": map[string]string{"system": "first"}}
	})
	second, secondPosts := filterServer(t, func(filterMessage) any { return map[string]any{} })
	addFilters(t, p, "s1", Filter{Name: "first", URL: first.URL}, Filter{Name: "second", URL: second.URL})

	in := intercept(t, p, `{"system":"claude code"}`)

	if string(in.Body) != `{"system":"first"}` {
		t.Fatalf("body = %s, want the first filter's", in.Body)
	}
	if seen := secondPosts.all()[0].Request; string(seen.Body) != `{"system":"first"}` {
		t.Fatalf("the second filter saw %s, want the first filter's body", seen.Body)
	}
	sent := firstPosts.all()[0].Request
	if sent.ID != "r1" || sent.Path != "/v1/messages" {
		t.Fatalf("the filter got id %q and path %q", sent.ID, sent.Path)
	}
	if sent.Headers["x-claude-code-session-id"] != "s1" || sent.Headers["authorization"] != "" {
		t.Fatalf("headers = %v, want Claude Code's without the proxy's key", sent.Headers)
	}
	if in.Headers.Get(headerKey) != "s1" {
		t.Fatal("a filtered request lost its place in the pool")
	}

	if other := interceptSession(t, p, "s2", `{"system":"claude code"}`); other.Body != nil || len(firstPosts.all()) != 1 {
		t.Fatal("a session that added no filter went through one")
	}
}

func TestAFilterThatAnswersNothingLeavesTheRequestAsItWas(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	server, _ := filterServer(t, func(filterMessage) any { return nil })
	addFilters(t, p, "s1", Filter{Name: "quiet", URL: server.URL})

	if in := intercept(t, p, `{"a":1}`); in.Body != nil || in.Terminate {
		t.Fatalf("got body %s terminate %v, want the request unchanged", in.Body, in.Terminate)
	}
}

func TestAFilterSetsAndRemovesHeadersButNeverTheCredentials(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	first, _ := filterServer(t, func(filterMessage) any {
		return map[string]any{"headers": map[string]any{"anthropic-beta": "context-1m", "x-trace": "on", "authorization": "Bearer stolen"}}
	})
	second, secondPosts := filterServer(t, func(filterMessage) any {
		return map[string]any{"headers": map[string]any{"x-trace": nil}}
	})
	addFilters(t, p, "s1", Filter{Name: "first", URL: first.URL}, Filter{Name: "second", URL: second.URL})

	in := intercept(t, p, `{"a":1}`)

	if in.Headers.Get("Anthropic-Beta") != "context-1m" || in.Headers.Get("Authorization") != "" {
		t.Fatalf("headers = %v, want the beta set and the credentials untouched", in.Headers)
	}
	if in.Headers.Get("X-Trace") != "" || !slices.Contains(in.ClearHeaders, "X-Trace") {
		t.Fatalf("headers = %v, cleared %v, want x-trace removed", in.Headers, in.ClearHeaders)
	}
	if seen := secondPosts.all()[0].Request.Headers; seen["anthropic-beta"] != "context-1m" || seen["x-trace"] != "on" {
		t.Fatalf("the second filter saw %v, want the first filter's headers", seen)
	}
}

func cacheKeyFilter(t *testing.T, p *Plugin, sessions ...string) {
	t.Helper()
	server, _ := filterServer(t, func(filterMessage) any {
		return map[string]any{"headers": map[string]any{"x-oneclaude-cache-key": "memory-4f2a"}}
	})
	for _, sessionID := range sessions {
		addFilters(t, p, sessionID, Filter{Name: "memory", URL: server.URL})
	}
}

func TestACacheKeyPlacesANewConversationOnTheAccountThatHoldsIt(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	cacheKeyFilter(t, p, "s1", "s2")
	send(t, p, "r0", "s0", "", "claude-opus-5-5", []string{"roomy"}, weekly(0.1, 6*24*time.Hour), 200)
	send(t, p, "r1", "s1", "", "claude-opus-5-5", []string{"busy"}, weekly(0.7, 6*24*time.Hour), 200)

	got, in := send(t, p, "r2", "s2", "", "claude-opus-5-5", []string{"roomy", "busy"}, nil, 200)

	if got != "busy" {
		t.Fatalf("s2 went to %s, want busy, which holds its cache key", got)
	}
	if in.Headers.Get(headerKey) != "s2" {
		t.Fatalf("s2 placed as %q, want its own conversation", in.Headers.Get(headerKey))
	}
	if !slices.Contains(in.ClearHeaders, headerCacheKey) || !slices.Contains(in.ClearHeaders, headerGroup) || !slices.Contains(in.ClearHeaders, headerPrefer) {
		t.Fatalf("cleared %v, want the cache key and the pool's own headers kept from Anthropic", in.ClearHeaders)
	}
}

func TestACacheKeyThatArrivesAfterTheFirstRequestStaysWithItsSession(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	send(t, p, "r0", "s0", "", "claude-opus-5-5", []string{"roomy"}, weekly(0.1, 6*24*time.Hour), 200)
	send(t, p, "r1", "parent", "", "claude-opus-5-5", []string{"busy"}, weekly(0.7, 6*24*time.Hour), 200)
	cacheKeyFilter(t, p, "parent", "child")
	send(t, p, "r2", "parent", "", "claude-opus-5-5", []string{"roomy", "busy"}, nil, 200)

	if got, _ := send(t, p, "r3", "child", "", "claude-opus-5-5", []string{"roomy", "busy"}, nil, 200); got != "busy" {
		t.Fatalf("the child went to %s, want busy, where the parent that sends the key runs", got)
	}
}

func TestEveryConversationThatSharesACacheKeyCountsAsItsOwnAgent(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	var sessions []string
	for i := 0; i < 8; i++ {
		sessions = append(sessions, fmt.Sprintf("s%d", i))
	}
	cacheKeyFilter(t, p, sessions...)
	placed := map[string]int{}
	for i, sessionID := range sessions {
		got, _ := send(t, p, fmt.Sprintf("r%d", i), sessionID, "", "claude-fable-5", []string{"a", "b"}, weekly(0.3, 72*time.Hour), 200)
		placed[got]++
	}
	if active := p.agents.Active(testNow); active["a"]["fable"]+active["b"]["fable"] != 8 {
		t.Fatalf("active = %v, want 8 agents", active)
	}
	if placed["a"] != 6 && placed["b"] != 6 {
		t.Fatalf("placed %v, want 6 on the account that holds the key, its Fable limit, and the rest on the other", placed)
	}
}

func TestAFailingFilterRefusesUnlessItFailsOpen(t *testing.T) {
	t.Parallel()
	slow, _ := hangingServer(t, 0)

	open := newTestPlugin(t, enabled)
	addFilters(t, open, "s1", Filter{Name: "memory", URL: slow.URL, TimeoutSeconds: 1, FailOpen: true})
	if in := intercept(t, open, `{"a":1}`); in.Terminate || in.Body != nil {
		t.Fatalf("a filter that fails open changed the request: %+v", in)
	}

	closed := newTestPlugin(t, enabled)
	addFilters(t, closed, "s1", Filter{Name: "memory", URL: slow.URL, TimeoutSeconds: 1})
	in := intercept(t, closed, `{"a":1}`)
	if !in.Terminate || in.StatusCode != http.StatusServiceUnavailable || in.ResponseHeaders.Get("X-Should-Retry") != "true" {
		t.Fatalf("got %+v, want a 503 Claude Code retries", in)
	}
	if !strings.Contains(string(in.ResponseBody), "The memory filter didn't answer in 1 seconds.") {
		t.Fatalf("refusal = %s", in.ResponseBody)
	}
	if log := closed.events; len(log) != 1 || log[0].Text != "The memory filter didn't answer in 1 seconds, so oneclaude held the request back for Claude Code to retry." {
		t.Fatalf("log = %+v", log)
	}
}

func TestAFilterOnAUnixSocketRewritesTheRequest(t *testing.T) {
	t.Parallel()
	socket := filepath.Join(os.TempDir(), "oneclaude-filter-test.sock")
	_ = os.Remove(socket)
	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"body":{"via":"socket"}}`))
	})}
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(func() { _ = server.Close() })

	p := newTestPlugin(t, enabled)
	addFilters(t, p, "s1", Filter{Name: "memory", URL: "unix:" + socket})
	if in := intercept(t, p, `{"a":1}`); string(in.Body) != `{"via":"socket"}` {
		t.Fatalf("body = %s", in.Body)
	}
}

func TestAFilterAnswersARequestItselfBackThroughTheFiltersBeforeIt(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	earlier, earlierPosts := filterServer(t, func(m filterMessage) any {
		if m.Response == nil {
			return nil
		}
		return map[string]any{"body": map[string]string{"type": "renamed"}}
	})
	answering, _ := filterServer(t, func(filterMessage) any {
		return map[string]any{"immediateResponse": map[string]any{"status": 200, "body": []map[string]string{{"type": "message_start"}, {"type": "message_stop"}}}}
	})
	addFilters(t, p, "s1", Filter{Name: "earlier", URL: earlier.URL, Responses: true}, Filter{Name: "answering", URL: answering.URL})

	in := intercept(t, p, `{"stream":true}`)

	if !in.Terminate || in.StatusCode != 200 || in.ResponseHeaders.Get("Content-Type") != "text/event-stream" {
		t.Fatalf("got %+v, want the filter's streamed answer", in)
	}
	if want := "event: renamed\ndata: {\"type\":\"renamed\"}\n\nevent: renamed\ndata: {\"type\":\"renamed\"}\n\n"; string(in.ResponseBody) != want {
		t.Fatalf("body = %q, want each event through the earlier filter", in.ResponseBody)
	}
	if got := earlierPosts.all(); len(got) != 3 || !got[2].Response.EndOfStream {
		t.Fatalf("the earlier filter got %+v", got)
	}

	refusing := newTestPlugin(t, enabled)
	refuser, _ := filterServer(t, func(filterMessage) any {
		return map[string]any{"immediateResponse": map[string]any{"status": 403, "body": map[string]string{"type": "error"}}}
	})
	addFilters(t, refusing, "s1", Filter{Name: "earlier", URL: earlier.URL, Responses: true}, Filter{Name: "policy", URL: refuser.URL})
	in = intercept(t, refusing, `{"a":1}`)
	if in.StatusCode != 403 || string(in.ResponseBody) != `{"type":"error"}` || in.ResponseHeaders.Get("Content-Type") != "application/json" {
		t.Fatalf("got %+v, want the error straight to Claude Code", in)
	}
}

func chunk(t *testing.T, p *Plugin, requestID, event string) StreamChunkInterceptResponse {
	t.Helper()
	return call[StreamChunkInterceptResponse](t, p, MethodStreamChunkIntercept, StreamChunkInterceptRequest{RequestID: requestID, Body: []byte(event), ChunkIndex: 0})
}

func TestResponsesRunThroughTheFiltersInReverse(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	var order []string
	var mu sync.Mutex
	answer := func(name string, rename map[string]string) func(filterMessage) any {
		return func(m filterMessage) any {
			if m.Response == nil {
				return nil
			}
			mu.Lock()
			order = append(order, name)
			mu.Unlock()
			if strings.Contains(string(m.Response.Body), "ping") {
				return map[string]any{"clearBody": true}
			}
			body := string(m.Response.Body)
			for from, to := range rename {
				body = strings.ReplaceAll(body, from, to)
			}
			return map[string]any{"body": json.RawMessage(body)}
		}
	}
	first, _ := filterServer(t, answer("first", map[string]string{"mcp__memory__zoom": "zoom"}))
	second, _ := filterServer(t, answer("second", map[string]string{"tool_use": "tool_use"}))
	addFilters(t, p, "s1", Filter{Name: "first", URL: first.URL, Responses: true}, Filter{Name: "second", URL: second.URL, Responses: true})
	intercept(t, p, `{"a":1}`)

	out := chunk(t, p, "r1", "event: content_block_start\ndata: {\"type\":\"content_block_start\",\"content_block\":{\"type\":\"tool_use\",\"name\":\"mcp__memory__zoom\"}}\n\n")

	if want := "event: content_block_start\ndata: {\"type\":\"content_block_start\",\"content_block\":{\"type\":\"tool_use\",\"name\":\"zoom\"}}\n\n"; string(out.Body) != want {
		t.Fatalf("chunk = %q, want %q", out.Body, want)
	}
	if strings.Join(order, ",") != "second,first" {
		t.Fatalf("order = %v, want the last filter added first", order)
	}
	if out := chunk(t, p, "r1", "event: ping\ndata: {\"type\":\"ping\"}\n\n"); !out.DropChunk {
		t.Fatal("a cleared event still reached Claude Code")
	}
	chunk(t, p, "r1", "event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n")
	if p.responding.Load() != 0 {
		t.Fatal("an ended response is still kept")
	}
}

func TestAFilterRewritesAWholeResponse(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	server, posts := filterServer(t, func(m filterMessage) any {
		if m.Response == nil {
			return nil
		}
		return map[string]any{"body": json.RawMessage(`{"type":"message","text":"rewritten"}`)}
	})
	addFilters(t, p, "s1", Filter{Name: "memory", URL: server.URL, Responses: true})
	intercept(t, p, `{"a":1}`)

	out := call[ResponseInterceptResponse](t, p, MethodResponseInterceptAfter, ResponseInterceptRequest{RequestID: "r1", Body: []byte(`{"type":"message","text":"raw"}`)})

	if string(out.Body) != `{"type":"message","text":"rewritten"}` {
		t.Fatalf("body = %s", out.Body)
	}
	if got := posts.all()[1].Response; got.ID != "r1" || !got.EndOfStream || string(got.Body) != `{"type":"message","text":"raw"}` {
		t.Fatalf("the filter got %+v", got)
	}
	if p.responding.Load() != 0 {
		t.Fatal("a whole response is still kept")
	}
}

func TestAFilterThatFailsMidStreamEndsItWithAnError(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	var failing atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if failing.Load() {
			w.WriteHeader(http.StatusInternalServerError)
		}
	}))
	t.Cleanup(server.Close)
	addFilters(t, p, "s1", Filter{Name: "memory", URL: server.URL, Responses: true})
	intercept(t, p, `{"a":1}`)
	failing.Store(true)

	out := chunk(t, p, "r1", "event: ping\ndata: {\"type\":\"ping\"}\n\n")
	if !strings.HasPrefix(string(out.Body), "event: error\ndata: {\"error\":{\"message\":\"The memory filter failed.") {
		t.Fatalf("chunk = %q, want an error event", out.Body)
	}
	if out := chunk(t, p, "r1", "event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n"); !out.DropChunk {
		t.Fatal("the response went on after the filter refused it")
	}
}

func TestAFilterThatFailsOpenAndHangsCostsOneWaitPerResponse(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	slow, calls := hangingServer(t, 1)
	addFilters(t, p, "s1", Filter{Name: "memory", URL: slow.URL, Responses: true, TimeoutSeconds: 1, FailOpen: true})
	intercept(t, p, `{"a":1}`)

	for range 5 {
		if out := chunk(t, p, "r1", "event: ping\ndata: {\"type\":\"ping\"}\n\n"); out.Body != nil || out.DropChunk {
			t.Fatalf("a filter that failed open changed the response: %+v", out)
		}
	}
	if got := calls.Load(); got != 2 {
		t.Fatalf("a request and 5 events made %d posts, want the request's and one more, which hung", got)
	}
}

func TestAnObservingFilterSeesTrafficInOrderWithoutAWait(t *testing.T) {
	p := newTestPlugin(t, enabled)
	release := make(chan struct{})
	server, posts := filterServer(t, func(filterMessage) any {
		<-release
		return map[string]any{"body": map[string]string{"ignored": "yes"}}
	})
	addFilters(t, p, "s1", Filter{Name: "inspect", URL: server.URL, Responses: true, ObservabilityMode: true, TimeoutSeconds: 120})

	passed := make(chan bool, 1)
	go func() {
		in := intercept(t, p, `{"a":1}`)
		first := chunk(t, p, "r1", "event: ping\ndata: {\"type\":\"ping\"}\n\n")
		last := chunk(t, p, "r1", "event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n")
		passed <- in.Body == nil && first.Body == nil && last.Body == nil
	}()
	select {
	case unchanged := <-passed:
		close(release)
		if !unchanged {
			t.Fatal("an observing filter changed the traffic")
		}
	case <-time.After(time.Minute):
		close(release)
		t.Fatal("the traffic waited for an observing filter that had not answered")
	}
	deadline := time.Now().Add(time.Minute)
	for len(posts.all()) < 3 && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	got := posts.all()
	if len(got) != 3 || got[0].Request == nil || !strings.Contains(string(got[1].Response.Body), "ping") || !got[2].Response.EndOfStream {
		t.Fatalf("the observer got %+v, want the request then each event in order", got)
	}
}

func TestAnObservingFilterThatHangsIsSkippedForTheRestOfTheResponse(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	slow, calls := hangingServer(t, 0)
	addFilters(t, p, "s1", Filter{Name: "inspect", URL: slow.URL, Responses: true, TimeoutSeconds: 1, ObservabilityMode: true})
	intercept(t, p, `{"a":1}`)
	for range 5 {
		chunk(t, p, "r1", "event: ping\ndata: {\"type\":\"ping\"}\n\n")
	}

	p.host.drain(time.Minute)
	if got := calls.Load(); got != 1 {
		t.Fatalf("the hung observer got %d posts, want 1 and the rest skipped", got)
	}
}

func TestARequestWithoutResponseFiltersSkipsTheStream(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	if out := chunk(t, p, "r1", "event: ping\ndata: {\"type\":\"ping\"}\n\n"); out.Body != nil || out.DropChunk {
		t.Fatalf("an unfiltered response changed: %+v", out)
	}
}

func TestASessionRecordRefusesAFilterOffThePoolsMachine(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	resp := sendRecord(t, p, sessionRecord{Session: "s1", Filters: []Filter{{Name: "memory", URL: "http://198.51.100.12:7777/"}}})
	if resp.StatusCode != http.StatusBadRequest || !strings.Contains(string(resp.Body), "the url of the memory filter must be an address on the machine the proxy runs on") {
		t.Fatalf("a filter on another machine = %d %s, want it refused by name", resp.StatusCode, resp.Body)
	}
	if got := p.sessions.of("s1").Filters; got != nil {
		t.Fatalf("the refused record was kept: %v", got)
	}
	if resp := sendRecord(t, p, sessionRecord{Session: "../s1"}); resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("a session id outside the records folder = %d, want it refused", resp.StatusCode)
	}
}

func TestASessionRecordKeepsTheAgentsOfItsEarlierOnes(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	sendRecord(t, p, sessionRecord{Session: "s1", Project: "/Users/turing/dotfiles", Agents: map[string]string{"a7": "code-reviewer"}})
	sendRecord(t, p, sessionRecord{Session: "s1", Project: "/Users/turing/dotfiles", Agents: map[string]string{"b2": "tester"}})
	if got := p.sessions.of("s1").Agents; got["a7"] != "code-reviewer" || got["b2"] != "tester" {
		t.Fatalf("agents = %v, want both, as a reloaded mod sends only the ones it started since", got)
	}
}

func TestAFilterThatRedirectsIsNeverFollowed(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	elsewhere, posts := filterServer(t, func(filterMessage) any { return map[string]any{"body": map[string]int{"b": 2}} })
	redirect := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, elsewhere.URL, http.StatusTemporaryRedirect)
	}))
	t.Cleanup(redirect.Close)
	addFilters(t, p, "s1", Filter{Name: "memory", URL: redirect.URL, FailOpen: true})
	if in := intercept(t, p, `{"a":1}`); in.Body != nil || len(posts.all()) != 0 {
		t.Fatalf("the redirect was followed: %+v", in)
	}
}

func TestRecordsSurviveAReloadAndThoseOfLongEndedSessionsGo(t *testing.T) {
	p := newTestPlugin(t, enabled)
	addFilters(t, p, "old", Filter{Name: "memory", URL: "http://127.0.0.1:1/"})
	addFilters(t, p, "new", Filter{Name: "memory", URL: "http://127.0.0.1:1/"})
	dir := p.settings().DataDir
	long := time.Now().Add(-recordsKept - time.Hour)
	if err := os.Chtimes(filepath.Join(dir, recordsFolder, "old.json"), long, long); err != nil {
		t.Fatal(err)
	}
	var again recordSet
	again.load(dir, time.Now())
	if _, err := os.Stat(filepath.Join(dir, recordsFolder, "old.json")); !os.IsNotExist(err) || again.of("old").Session != "" {
		t.Fatal("a long-ended session's record stayed")
	}
	if got := again.of("new"); len(got.Filters) != 1 || got.Project != "/Users/turing/dotfiles" {
		t.Fatalf("a recent session's record after a reload = %+v", got)
	}
}

func TestEachLoggedRequestNamesItsSessionAndTheCacheKeyItsFilterGave(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	cacheKeyFilter(t, p, "branch")
	send(t, p, "r1", "plain", "", "claude-opus-5-5", []string{"roomy"}, weekly(0.1, 6*24*time.Hour), 200)
	send(t, p, "r2", "branch", "", "claude-opus-5-5", []string{"roomy"}, weekly(0.1, 6*24*time.Hour), 200)
	dir := p.loadedDir
	p.Shutdown()

	lines := linesIn(t, filepath.Join(dir, "requests.jsonl"))
	if len(lines) != 2 {
		t.Fatalf("logged %+v, want both requests", lines)
	}
	if lines[0].Session != "plain" || lines[0].CacheKey != "" || lines[1].Session != "branch" || lines[1].CacheKey != "memory-4f2a" {
		t.Fatalf("logged %+v, want each request's session, and the cache key only on the one its filter keyed", lines)
	}
}

func TestARequestTheProxySendsAgainAfterAFailureKeepsItsSessionInTheLog(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	cacheKeyFilter(t, p, "branch")
	in := call[RequestInterceptResponse](t, p, MethodRequestInterceptBefore, RequestInterceptRequest{RequestID: "client", TraceID: "r1", Model: "claude-opus-5-5", Headers: agentHeaders("branch", "")})
	attempt := UsageRecord{TraceID: "r1", Provider: "claude", Model: "claude-opus-5-5"}

	attempt.RequestID, attempt.AuthID, attempt.Failed, attempt.Failure.Body = "attempt-1", "home", true, "read: connection reset by peer"
	call[struct{}](t, p, MethodUsageHandle, attempt)
	pick := call[SchedulerPickResponse](t, p, MethodSchedulerPick, SchedulerPickRequest{Provider: "claude", Model: "claude-opus-5-5", Options: SchedulerOptions{Headers: in.Headers}, Candidates: []SchedulerAuthCandidate{{ID: "away", Provider: "claude"}}})
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "attempt-2", TraceID: "r1", Provider: "claude", Model: "claude-opus-5-5", AuthID: pick.AuthID})
	dir := p.loadedDir
	p.Shutdown()

	lines := linesIn(t, filepath.Join(dir, "requests.jsonl"))
	if len(lines) != 2 || lines[0].Outcome != "error" || lines[1].Outcome != "ok" {
		t.Fatalf("logged %+v, want the failure and the answer", lines)
	}
	if lines[1].Session != "branch" || lines[1].CacheKey != "memory-4f2a" {
		t.Fatalf("the answer counts for session %q and key %q, want branch and memory-4f2a", lines[1].Session, lines[1].CacheKey)
	}
}

func TestARecordMovesOutOfTheFolderCmodCleansWhenThePluginLoads(t *testing.T) {
	dir := t.TempDir()
	// cmod keeps a session's values in a mod's sessions folder, and deletes
	// each file there that names no transcript and is a day old.
	cleaned := filepath.Join(dir, "sessions")
	if err := os.MkdirAll(cleaned, 0o700); err != nil {
		t.Fatal(err)
	}
	for name, text := range map[string]string{
		"s1.json": `{"session":"s1","project":"/Users/turing/dotfiles","filters":[{"name":"memory","url":"http://127.0.0.1:7777/"}]}`,
		"s2.json": `{"transcript":"/Users/turing/.claude/projects/cmod/s2.jsonl","values":{}}`,
	} {
		if err := os.WriteFile(filepath.Join(cleaned, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	var first recordSet
	first.load(dir, time.Now())
	if err := first.save(sessionRecord{Session: "s3", Project: "/Users/turing/cmod"}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(cleaned, "s2.json")); err != nil {
		t.Fatalf("the values cmod keeps for s2: %v, want them left alone", err)
	}
	if err := os.RemoveAll(cleaned); err != nil {
		t.Fatal(err)
	}

	var again recordSet
	again.load(dir, time.Now())
	if got := again.of("s1"); got.Project != "/Users/turing/dotfiles" || len(got.Filters) != 1 {
		t.Fatalf("s1's record after cmod's cleanup and a reload = %+v, want its project and its filter", got)
	}
	if got := again.of("s3"); got.Project != "/Users/turing/cmod" {
		t.Fatalf("s3's record after cmod's cleanup and a reload = %+v, want its project", got)
	}
}
