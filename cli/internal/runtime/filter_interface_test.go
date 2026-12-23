package runtime

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

const (
	poolDevice  = "pool-device"
	otherDevice = "other-device"
)

// A program provides an interface on a device, answering each of its calls
// with answer. A nil answer never comes.
type program struct {
	device string
	answer func(method string, args []json.RawMessage) any
}

type served struct {
	method string
	device string
	args   []json.RawMessage
}

// fakeCmod is the cmod serve of a store: it lists the programs of
// memory/Filter by device and carries each call to the one it names.
type fakeCmod struct {
	store string

	mu         sync.Mutex
	programs   map[string]program
	connection int
	opened     int
	outbox     chan any
	calls      []served
	listed     []string
	cancelled  int
	told       chan served
}

func newFakeCmod(t *testing.T, programs ...program) *fakeCmod {
	t.Helper()
	store, err := os.MkdirTemp("/tmp", "oneclaude-cmod")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(store) })
	if err := os.WriteFile(filepath.Join(store, "device.json"), []byte(`{"id":"`+poolDevice+`"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	listener, err := net.Listen("unix", filepath.Join(store, "serve.sock"))
	if err != nil {
		t.Fatal(err)
	}
	c := &fakeCmod{store: store, programs: map[string]program{}, outbox: make(chan any, 100), told: make(chan served, 100)}
	for _, each := range programs {
		c.programs[each.device] = each
	}
	server := &http.Server{Handler: http.HandlerFunc(c.serve)}
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(func() { _ = server.Close() })
	return c
}

func (c *fakeCmod) serve(w http.ResponseWriter, r *http.Request) {
	c.mu.Lock()
	if r.URL.Path == "/rpc/connect" {
		c.connection++
		c.opened++
		_ = json.NewEncoder(w).Encode(map[string]string{"connection": string(rune('a' + c.connection))})
		c.mu.Unlock()
		return
	}
	isOpen := r.URL.Path == "/rpc/"+string(rune('a'+c.connection))
	c.mu.Unlock()
	if !isOpen {
		w.WriteHeader(http.StatusGone)
		return
	}
	switch r.Method {
	case http.MethodGet:
		select {
		case message := <-c.outbox:
			_ = json.NewEncoder(w).Encode([]any{message})
		case <-r.Context().Done():
		}
	case http.MethodPost:
		body, _ := io.ReadAll(r.Body)
		w.WriteHeader(http.StatusNoContent)
		c.take(body)
	}
}

func (c *fakeCmod) take(body []byte) {
	var message struct {
		ID     json.RawMessage `json:"id"`
		Method string          `json:"method"`
		Params struct {
			Method string            `json:"method"`
			Args   []json.RawMessage `json:"args"`
			Device json.RawMessage   `json:"device"`
		} `json:"params"`
	}
	_ = json.Unmarshal(body, &message)
	reply := map[string]any{"jsonrpc": "2.0", "id": message.ID}
	c.mu.Lock()
	defer c.mu.Unlock()
	switch message.Method {
	case "$/cancelRequest":
		c.cancelled++
		return
	case "$/providers":
		var device string
		_ = json.Unmarshal(message.Params.Device, &device)
		c.listed = append(c.listed, device)
		found := []any{}
		for id := range c.programs {
			if device == "" || device == id {
				found = append(found, map[string]any{"mod": "memory", "program": "memory", "device": map[string]string{"id": id, "name": id}})
			}
		}
		reply["result"] = found
	case "$/call":
		var device struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(message.Params.Device, &device)
		each, runs := c.programs[device.ID]
		if !runs {
			reply["error"] = map[string]any{"code": -32097, "message": "memory's memory program does not run"}
			break
		}
		call := served{method: message.Params.Method, device: device.ID, args: message.Params.Args}
		c.calls = append(c.calls, call)
		if call.method == "response" {
			c.told <- call
		}
		answer := each.answer(call.method, call.args)
		if answer == nil {
			return
		}
		reply["result"] = answer
	}
	c.outbox <- reply
}

func (c *fakeCmod) with(change func()) {
	c.mu.Lock()
	defer c.mu.Unlock()
	change()
}

// pluginIn is a plugin whose data folder is in the store, as cmod gives it.
func (c *fakeCmod) pluginIn(t *testing.T) *Plugin {
	t.Helper()
	return pluginInStore(t, c.store)
}

func pluginInStore(t *testing.T, store string) *Plugin {
	t.Helper()
	p := New(Options{Name: "oneclaude", Version: "test", NoPoller: true, Now: func() time.Time { return testNow }})
	payload, _ := json.Marshal(LifecycleRequest{ConfigYAML: []byte(enabled + "\ndata-dir: " + filepath.Join(store, "data", "oneclaude")), SchemaVersion: 1})
	if _, ok := p.Call(MethodPluginRegister, payload); !ok {
		t.Fatal("register failed")
	}
	t.Cleanup(p.Shutdown)
	return p
}

func answering(answer any) func(string, []json.RawMessage) any {
	return func(string, []json.RawMessage) any { return answer }
}

func memoryFilter() Filter {
	return Filter{Name: "memory", Interface: "memory/Filter", Metadata: json.RawMessage(`{"history":"h1"}`), Responses: true}
}

func TestAnInterfaceFilterSendsClaudeTheSameRequestAsAUrlFilter(t *testing.T) {
	t.Parallel()
	answer := map[string]any{
		"body":    json.RawMessage(`{"system":"é <&> 漢字","tools":[{"zeta":0.1,"alpha":1}]}`),
		"headers": map[string]any{"x-oneclaude-cache-key": "memory-1", "anthropic-beta": "context-1m"},
	}
	server, posted := filterServer(t, func(filterMessage) any { return answer })
	byURL := newTestPlugin(t, enabled)
	addFilters(t, byURL, "s1", Filter{Name: "memory", URL: server.URL})
	cmod := newFakeCmod(t, program{device: poolDevice, answer: answering(answer)})
	byInterface := cmod.pluginIn(t)
	addFilters(t, byInterface, "s1", memoryFilter())

	want, got := intercept(t, byURL, `{"system":"claude code"}`), intercept(t, byInterface, `{"system":"claude code"}`)

	if string(got.Body) != string(want.Body) || len(got.Body) == 0 {
		t.Fatalf("body = %s, want the url filter's %s", got.Body, want.Body)
	}
	if got.Headers.Get(headerGroup) != "cache/memory-1" || mustEncode(got.Headers) != mustEncode(want.Headers) {
		t.Fatalf("headers = %v, want the url filter's %v", got.Headers, want.Headers)
	}
	call := cmod.calls[0]
	if call.method != "request" || len(call.args) != 2 || string(call.args[1]) != `{"history":"h1"}` {
		t.Fatalf("called %s with %s", call.method, call.args)
	}
	if string(call.args[0]) != mustEncode(posted.all()[0]) {
		t.Fatalf("message = %s, want the url filter's %s", call.args[0], mustEncode(posted.all()[0]))
	}
}

func mustEncode(value any) string {
	encoded, _ := json.Marshal(value)
	return string(encoded)
}

func TestAFiltersProgramOnThePoolsComputerIsCalledWithNoAskOfTheOthers(t *testing.T) {
	t.Parallel()
	cmod := newFakeCmod(t, program{device: poolDevice, answer: answering(map[string]any{})}, program{device: otherDevice, answer: answering(map[string]any{})})
	p := cmod.pluginIn(t)
	addFilters(t, p, "s1", memoryFilter())
	intercept(t, p, `{}`)
	intercept(t, p, `{}`)
	if len(cmod.calls) != 2 || cmod.calls[0].device != poolDevice || cmod.calls[1].device != poolDevice {
		t.Fatalf("calls = %+v", cmod.calls)
	}
	if strings.Join(cmod.listed, ",") != poolDevice || cmod.opened != 1 {
		t.Fatalf("listed the providers of %q over %d connections, want the pool's device once over one", cmod.listed, cmod.opened)
	}
}

func TestAFiltersProgramOnAnotherDeviceIsCalledThere(t *testing.T) {
	t.Parallel()
	cmod := newFakeCmod(t, program{device: otherDevice, answer: answering(map[string]any{"body": map[string]string{"via": "other"}})})
	p := cmod.pluginIn(t)
	addFilters(t, p, "s1", memoryFilter())
	if in := intercept(t, p, `{}`); string(in.Body) != `{"via":"other"}` {
		t.Fatalf("body = %s", in.Body)
	}
}

func TestAnInterfaceFilterNoOneProgramAnswersRefusesAndNamesWhy(t *testing.T) {
	t.Parallel()
	refusal := func(p *Plugin) string {
		brief := memoryFilter()
		brief.TimeoutSeconds = 1
		addFilters(t, p, "s1", brief)
		in := intercept(t, p, `{}`)
		if !in.Terminate || in.StatusCode != http.StatusServiceUnavailable {
			t.Fatalf("got %+v, want a refusal", in)
		}
		return string(in.ResponseBody)
	}
	if got := refusal(newFakeCmod(t).pluginIn(t)); !strings.Contains(got, "The memory filter failed, as no program on the devices cmod reaches provides memory/Filter.") {
		t.Errorf("with no program: %s", got)
	}
	several := newFakeCmod(t, program{device: "studio"}, program{device: otherDevice})
	if got := refusal(several.pluginIn(t)); !strings.Contains(got, "memory on studio") || !strings.Contains(got, "memory on other-device") {
		t.Errorf("with two programs: %s", got)
	}
	if got := refusal(pluginInStore(t, t.TempDir())); !strings.Contains(got, "as cmod serve does not run on the computer the proxy runs on") {
		t.Errorf("with no cmod serve: %s", got)
	}
}

func TestAnInterfaceFilterThatHangsFailsOpenOrRefusesAsSet(t *testing.T) {
	t.Parallel()
	cmod := newFakeCmod(t, program{device: poolDevice, answer: answering(nil)})
	p := cmod.pluginIn(t)
	hanging := memoryFilter()
	hanging.TimeoutSeconds = 1
	addFilters(t, p, "s1", hanging)
	open := hanging
	open.FailOpen = true
	addFilters(t, p, "s2", open)

	var refused, passed RequestInterceptResponse
	var both sync.WaitGroup
	both.Add(2)
	go func() { defer both.Done(); refused = intercept(t, p, `{}`) }()
	go func() { defer both.Done(); passed = interceptSession(t, p, "s2", `{}`) }()
	both.Wait()

	if !refused.Terminate || !strings.Contains(string(refused.ResponseBody), "The memory filter didn't answer in 1 seconds.") {
		t.Errorf("got %+v, want a refusal", refused)
	}
	if passed.Terminate || passed.Body != nil {
		t.Errorf("got %+v, want the request unchanged", passed)
	}
	cancelled := 0
	for deadline := time.Now().Add(time.Minute); cancelled != 2 && time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		cmod.with(func() { cancelled = cmod.cancelled })
	}
	if cancelled != 2 {
		t.Errorf("cancelled %d calls, want both", cancelled)
	}
}

func (c *fakeCmod) toldOnce(t *testing.T) served {
	t.Helper()
	select {
	case call := <-c.told:
		return call
	case <-time.After(time.Minute):
		t.Fatal("the filter never heard the response")
		return served{}
	}
}

func TestAnInterfaceFilterHearsAStreamedResponseOnceWholeAfterItEnds(t *testing.T) {
	t.Parallel()
	cmod := newFakeCmod(t, program{device: poolDevice, answer: answering(map[string]any{})})
	p := cmod.pluginIn(t)
	renaming, _ := filterServer(t, func(m filterMessage) any {
		if m.Response != nil && strings.Contains(string(m.Response.Body), "Hi") {
			return map[string]any{"body": map[string]string{"type": "content_block_delta", "text": "Hello"}}
		}
		return nil
	})
	addFilters(t, p, "s1", Filter{Name: "inspect", URL: renaming.URL, Responses: true}, memoryFilter())
	intercept(t, p, `{}`)

	chunk(t, p, "r1", "event: message_start\ndata: {\"type\":\"message_start\"}\n\n")
	chunk(t, p, "r1", "event: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"text\":\"Hi\"}\n\n")
	if len(cmod.told) != 0 {
		t.Fatal("the filter heard the response before it ended")
	}
	chunk(t, p, "r1", "event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n")

	call := cmod.toldOnce(t)
	want := `{"response":{"id":"r1","body":[{"type":"message_start"},{"text":"Hello","type":"content_block_delta"},{"type":"message_stop"}],"endOfStream":true}}`
	if string(call.args[0]) != want || string(call.args[1]) != `{"history":"h1"}` {
		t.Fatalf("heard %s with %s, want what Claude Code read: %s", call.args[0], call.args[1], want)
	}
	if len(cmod.told) != 0 {
		t.Fatal("the filter heard the response twice")
	}
}

func TestAnInterfaceFilterHearsAWholeResponseAndNeverChangesIt(t *testing.T) {
	t.Parallel()
	cmod := newFakeCmod(t, program{device: poolDevice, answer: func(method string, _ []json.RawMessage) any {
		if method == "response" {
			return map[string]any{"body": map[string]string{"changed": "yes"}}
		}
		return map[string]any{}
	}})
	p := cmod.pluginIn(t)
	addFilters(t, p, "s1", memoryFilter())
	intercept(t, p, `{}`)
	out := call[ResponseInterceptResponse](t, p, MethodResponseInterceptAfter, ResponseInterceptRequest{RequestID: "r1", Body: []byte(`{"type":"message"}`)})
	if out.Body != nil {
		t.Fatalf("Claude Code got %s, want the response unchanged", out.Body)
	}
	if got := string(cmod.toldOnce(t).args[0]); got != `{"response":{"id":"r1","body":{"type":"message"},"endOfStream":true}}` {
		t.Fatalf("heard %s", got)
	}
}

func TestAFilterIsCalledAgainWhereItsProgramMovedAndAfterCmodRestarts(t *testing.T) {
	t.Parallel()
	cmod := newFakeCmod(t, program{device: poolDevice, answer: answering(map[string]any{"body": map[string]string{"via": "pool"}})})
	p := cmod.pluginIn(t)
	addFilters(t, p, "s1", memoryFilter())
	intercept(t, p, `{}`)

	cmod.with(func() {
		delete(cmod.programs, poolDevice)
		cmod.programs[otherDevice] = program{device: otherDevice, answer: answering(map[string]any{"body": map[string]string{"via": "other"}})}
	})
	if in := intercept(t, p, `{}`); string(in.Body) != `{"via":"other"}` {
		t.Fatalf("after the program moved: %+v", in)
	}

	cmod.with(func() { cmod.connection++ })
	if in := intercept(t, p, `{}`); string(in.Body) != `{"via":"other"}` {
		t.Fatalf("after cmod serve restarted: %+v", in)
	}
}

// patientFilter is totalrecall's: it waits for its program, and sends the
// request on when the program stays away.
func patientFilter(seconds int) Filter {
	f := memoryFilter()
	f.TimeoutSeconds, f.FailOpen = seconds, true
	return f
}

// interceptWhile sends a request, and restarts its filter's program once the
// request reached what reached tells.
func interceptWhile(t *testing.T, p *Plugin, reached func() bool, restart func()) RequestInterceptResponse {
	t.Helper()
	done := make(chan RequestInterceptResponse, 1)
	go func() { done <- intercept(t, p, `{"messages":["all of them"]}`) }()
	for deadline := time.Now().Add(time.Minute); !reached() && time.Now().Before(deadline); time.Sleep(time.Millisecond) {
	}
	restart()
	return <-done
}

func (c *fakeCmod) count(of func() int) int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return of()
}

func TestARequestSentWhileItsFiltersProgramRestartsWaitsForIt(t *testing.T) {
	t.Parallel()
	view := program{device: poolDevice, answer: answering(map[string]any{"body": map[string]string{"messages": "the view"}})}
	cmod := newFakeCmod(t)
	p := cmod.pluginIn(t)
	addFilters(t, p, "s1", patientFilter(120))
	in := interceptWhile(t, p, func() bool { return cmod.count(func() int { return len(cmod.listed) }) >= 2 }, func() {
		cmod.with(func() { cmod.programs[poolDevice] = view })
	})
	if string(in.Body) != `{"messages":"the view"}` {
		t.Fatalf("Claude got %q, want the filter's change", in.Body)
	}
}

func TestARequestItsFiltersProgramStoppedOnIsAskedAgain(t *testing.T) {
	t.Parallel()
	view := program{device: poolDevice, answer: answering(map[string]any{"body": map[string]string{"messages": "the view"}})}
	for name, stop := range map[string]func(*fakeCmod){
		"the program": func(c *fakeCmod) {
			c.outbox <- map[string]any{"jsonrpc": "2.0", "id": 2, "error": map[string]any{"code": -32099, "message": "The connection closed"}}
		},
		"cmod serve": func(c *fakeCmod) { c.connection++; c.outbox <- "gone" },
	} {
		cmod := newFakeCmod(t, program{device: poolDevice, answer: answering(nil)})
		p := cmod.pluginIn(t)
		addFilters(t, p, "s1", patientFilter(120))
		in := interceptWhile(t, p, func() bool { return cmod.count(func() int { return len(cmod.calls) }) == 1 }, func() {
			cmod.with(func() { cmod.programs[poolDevice] = view; stop(cmod) })
		})
		if string(in.Body) != `{"messages":"the view"}` {
			t.Errorf("after %s stopped, Claude got %q, want the filter's change", name, in.Body)
		}
	}
}

func TestARequestGoesOnUnchangedWhenItsFiltersProgramStaysDown(t *testing.T) {
	t.Parallel()
	p := newFakeCmod(t).pluginIn(t)
	addFilters(t, p, "s1", patientFilter(1))
	start := time.Now()
	in := intercept(t, p, `{}`)
	if in.Terminate || in.Body != nil {
		t.Errorf("got %+v, want the request unchanged", in)
	}
	if waited := time.Since(start); waited < time.Second {
		t.Errorf("waited %s, want the filter's 1 second", waited)
	}
}

func TestRequestsWaitOnceForAFiltersProgramThatStaysDown(t *testing.T) {
	t.Parallel()
	view := program{device: poolDevice, answer: answering(map[string]any{"body": map[string]string{"messages": "the view"}})}
	cmod := newFakeCmod(t)
	p := cmod.pluginIn(t)
	addFilters(t, p, "s1", patientFilter(1))
	looked := func() int { return cmod.count(func() int { return len(cmod.listed) }) }
	intercept(t, p, `{}`)
	first := looked()
	if in := intercept(t, p, `{}`); in.Terminate || in.Body != nil {
		t.Errorf("got %+v, want the request unchanged", in)
	}
	if second := looked() - first; second >= first {
		t.Errorf("the second request looked for the program %d times, and the first %d, want no second wait", second, first)
	}

	cmod.with(func() { cmod.programs[poolDevice] = view })
	if in := intercept(t, p, `{}`); string(in.Body) != `{"messages":"the view"}` {
		t.Fatalf("once the program was back, Claude got %q, want the filter's change", in.Body)
	}

	addFilters(t, p, "s1", patientFilter(120))
	cmod.with(func() { delete(cmod.programs, poolDevice) })
	before := looked()
	in := interceptWhile(t, p, func() bool { return looked() >= before+2 }, func() {
		cmod.with(func() { cmod.programs[poolDevice] = view })
	})
	if string(in.Body) != `{"messages":"the view"}` {
		t.Fatalf("at the next restart, Claude got %q, want the filter's change", in.Body)
	}
}

func TestAResponseItsFiltersProgramStoppedOnIsNotToldTwice(t *testing.T) {
	t.Parallel()
	cmod := newFakeCmod(t, program{device: poolDevice, answer: func(method string, _ []json.RawMessage) any {
		if method == "response" {
			return nil
		}
		return map[string]any{}
	}})
	p := cmod.pluginIn(t)
	addFilters(t, p, "s1", patientFilter(120))
	intercept(t, p, `{}`)
	call[ResponseInterceptResponse](t, p, MethodResponseInterceptAfter, ResponseInterceptRequest{RequestID: "r1", Body: []byte(`{"type":"message"}`)})
	cmod.toldOnce(t)
	cmod.outbox <- map[string]any{"jsonrpc": "2.0", "id": 3, "error": map[string]any{"code": -32099, "message": "The connection closed"}}
	select {
	case <-cmod.told:
		t.Fatal("the filter heard the response twice")
	case <-time.After(time.Second):
	}
}

func TestASessionRecordRefusesAFilterThatNamesBothOrNeitherPlace(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	for want, filter := range map[string]Filter{
		"needs a url or an interface, and not both": {Name: "memory"},
		"and not both":               {Name: "memory", URL: "http://127.0.0.1:1/", Interface: "memory/Filter"},
		"must be named as its mod":   {Name: "memory", Interface: "memory"},
		"takes no observabilityMode": {Name: "memory", Interface: "memory/Filter", ObservabilityMode: true},
	} {
		if resp := sendRecord(t, p, sessionRecord{Session: "s1", Filters: []Filter{filter}}); resp.StatusCode != http.StatusBadRequest || !strings.Contains(string(resp.Body), want) {
			t.Errorf("%+v: %d %s, want %q", filter, resp.StatusCode, resp.Body, want)
		}
	}
}
