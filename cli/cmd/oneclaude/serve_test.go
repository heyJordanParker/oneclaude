package main

import (
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

const servedHistory = `{"now":"2026-10-15T16:20:00Z","accounts":[{"name":"turing","auth_index":"t1","hours":[{"at":"2026-10-15T15:00:00Z","requests":5,"outcomes":{"ok":3,"quota":2},"tokens":{"input":10,"output":20,"cache_read":30,"cache_write":40}}]}],"log":[{"at":"2026-10-15T15:10:00Z","level":"WARN","text":"turing is empty"}]}`

const servedStatus = `{"version":"0.13.11","now":"2026-10-15T16:00:00Z","change":1,"blocks_change":1,"answers_within_ms":25000,"reads_blocks":true,"pool":{"used":0.58},"accounts":[{"name":"turing","auth_index":"t1"}],"codex":[],"log":[]}`

// fakePool answers the status, the proxy's credentials with turing's block,
// the Usage tables, the requests by the hour, and each action, and keeps what each action sent.
type fakePool struct {
	*httptest.Server
	mu      sync.Mutex
	actions []string
	status  string
}

func newFakePool(t *testing.T) *fakePool {
	pool := &fakePool{status: servedStatus}
	pool.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		pool.mu.Lock()
		status := pool.status
		pool.mu.Unlock()
		switch {
		case strings.HasSuffix(r.URL.Path, "/status.json"):
			if r.URL.Query().Get("after") == "1" && strings.Contains(status, `"change":1,`) {
				<-r.Context().Done()
				return
			}
			_, _ = io.WriteString(w, status)
		case strings.HasSuffix(r.URL.Path, "/auth-files"):
			_, _ = io.WriteString(w, `{"files":[{"auth_index":"t1","provider":"claude","cooldowns":[{"scope":"model","model_key":"claude-opus-5-5","reason":"not_found","retry_at":"2026-10-15T20:50:00Z"}]}]}`)
		case strings.HasSuffix(r.URL.Path, "/history.json"):
			_, _ = io.WriteString(w, servedHistory)
		case strings.HasSuffix(r.URL.Path, "/usage.json"):
			if r.URL.Query().Get("period") == "today" {
				http.NotFound(w, r)
				return
			}
			_, _ = io.WriteString(w, `{"today":"2026-10-15","rows":[{"key":"opus","label":"Opus 5.5","tokens":{"input":1000,"output":1950000,"cache_write":0,"cache_read":3000},"cost":{"input":1,"output":48.75,"cache_write":0,"cache_read":0.5}}],"total":{"key":"","label":"All","tokens":{"input":0,"output":0,"cache_write":0,"cache_read":0},"cost":{"input":0,"output":0,"cache_write":0,"cache_read":0}},"days":[]}`)
		case strings.HasSuffix(r.URL.Path, "/retry"), strings.HasSuffix(r.URL.Path, "/reset"):
			body, _ := io.ReadAll(r.Body)
			pool.mu.Lock()
			pool.actions = append(pool.actions, r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]+" "+r.Header.Get("Authorization")+" "+string(body))
			pool.mu.Unlock()
			_, _ = io.WriteString(w, `{"status":"ok"}`)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(pool.Close)
	return pool
}

// pointedAt is a home whose Claude Code sends its traffic to pool, and a data
// folder that holds the management key.
func pointedAt(t *testing.T, pool string) (home, data string) {
	t.Setenv("ANTHROPIC_BASE_URL", "")
	home, data = t.TempDir(), t.TempDir()
	settings := filepath.Join(home, ".claude", "settings.json")
	if err := os.MkdirAll(filepath.Dir(settings), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(settings, []byte(`{"env":{"ANTHROPIC_BASE_URL":"`+pool+`"}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(data, keyFile), []byte("oneclaude"), 0o600); err != nil {
		t.Fatal(err)
	}
	return home, data
}

// following has watched follow its pool until the test ends, and waits then for
// it to stop, because it writes into the folder the test deletes.
func following(t *testing.T, watched *watchedPool) context.Context {
	ctx, cancel := context.WithCancel(context.Background())
	stopped := make(chan struct{})
	go func() { defer close(stopped); watched.follow(ctx) }()
	t.Cleanup(func() { cancel(); <-stopped })
	return ctx
}

func eventually(t *testing.T, what string, done func() bool) {
	t.Helper()
	for deadline := time.Now().Add(time.Minute); time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		if done() {
			return
		}
	}
	t.Fatalf("%s did not happen within a minute", what)
}

func TestTheProgramFollowsThePoolAndKeepsItsStatusWithTheProxysBlocks(t *testing.T) {
	pool := newFakePool(t)
	home, data := pointedAt(t, pool.URL)
	watched := newWatchedPool(data, home, "mac")
	following(t, watched)
	eventually(t, "the reading with turing's block", func() bool {
		view := watched.snapshot()
		return view.Reading != nil && len(view.Reading.Blocks["t1"]) == 1
	})
	view := watched.snapshot()
	if string(view.Reading.Status) != servedStatus || view.Problem != nil {
		t.Fatalf("status %s, problem %v", view.Reading.Status, view.Problem)
	}
	if got := view.Reading.Blocks["t1"][0]; got != (poolBlock{Model: "claude-opus-5-5", Until: "2026-10-15T20:50:00Z", Reason: "not_found"}) {
		t.Fatalf("block %+v", got)
	}
	shared, _ := os.ReadFile(filepath.Join(data, "blocks.json"))
	if !strings.Contains(string(shared), `"change":1`) {
		t.Fatalf("blocks.json %s shares no blocks change", shared)
	}
}

func TestTheProgramReadsThePoolClaudeCodesSettingsNameWhateverSessionStartedIt(t *testing.T) {
	pool := newFakePool(t)
	home, data := pointedAt(t, pool.URL)
	t.Setenv("ANTHROPIC_BASE_URL", "http://127.0.0.1:1")
	watched := newWatchedPool(data, home, "mac")
	following(t, watched)
	eventually(t, "the reading from the pool in Claude Code's settings", func() bool {
		view := watched.snapshot()
		return view.Reading != nil && view.Problem == nil
	})
}

func TestTheProgramKeepsTheLastReadingAndNamesTheProblemWhileThePoolDoesNotAnswer(t *testing.T) {
	pool := newFakePool(t)
	home, data := pointedAt(t, pool.URL)
	watched := newWatchedPool(data, home, "")
	following(t, watched)
	eventually(t, "the first reading", func() bool { return watched.snapshot().Reading != nil })
	pool.CloseClientConnections()
	pool.Close()
	eventually(t, "the problem", func() bool {
		view := watched.snapshot()
		return view.Problem != nil && *view.Problem == "proxy-down" && view.Reading != nil
	})
}

func TestTheProgramActsOnAnAccountByItsNameAndNamesTheCause(t *testing.T) {
	pool := newFakePool(t)
	home, data := pointedAt(t, pool.URL)
	watched := newWatchedPool(data, home, "")
	ctx := following(t, watched)
	eventually(t, "the first reading", func() bool { return watched.snapshot().Reading != nil })
	if err := watched.act(ctx, "turing", "retry"); err != nil {
		t.Fatal(err)
	}
	if err := watched.act(ctx, "turing", "reset"); err != nil {
		t.Fatal(err)
	}
	if strings.Join(pool.actions, "\n") != "retry Bearer oneclaude {\"auth_index\":\"t1\"}\nreset Bearer oneclaude {\"auth_index\":\"t1\"}" {
		t.Fatalf("actions %q", pool.actions)
	}
	if err := watched.act(ctx, "hopper", "retry"); err == nil || err.Error() != "The proxy holds no account hopper." {
		t.Fatalf("hopper: %v", err)
	}
}

func TestTheProgramAnswersThePanelsLinkWhereNoBrowserIs(t *testing.T) {
	t.Setenv("SSH_CONNECTION", "100.64.0.2 50000 100.64.0.1 22")
	home, data := pointedAt(t, "http://devbox:8317")
	panelLink := poolProvider(newWatchedPool(data, home, ""), "", "oneclaude", "oneclaude").methods["panelLink"]
	if panelLink == nil {
		t.Fatal("oneclaude/Pool has no panelLink")
	}
	asked := func(page string) string {
		t.Helper()
		answer, err := panelLink(context.Background(), json.RawMessage(`{"page":"`+page+`"}`))
		if err != nil {
			t.Fatal(err)
		}
		return answer.(map[string]string)["href"]
	}
	dashboard := "http://devbox:8317/v0/resource/plugins/oneclaude/dashboard#key=oneclaude&page="
	if got := asked("dashboard"); got != dashboard+"%2Fplugin-pages%2Foneclaude%2F0" {
		t.Fatalf("dashboard %s", got)
	}
	if got := asked("sign-in"); got != dashboard+"%2Foauth" {
		t.Fatalf("sign-in %s", got)
	}
	if _, err := panelLink(context.Background(), json.RawMessage(`{"page":"billing"}`)); err == nil || err.Error() != "The panel has no page billing." {
		t.Fatalf("billing: %v", err)
	}
	if err := os.Remove(filepath.Join(data, keyFile)); err != nil {
		t.Fatal(err)
	}
	if got := asked("sign-in"); got != "http://devbox:8317/management.html#/oauth" {
		t.Fatalf("with no key %s", got)
	}
}

func TestTheProgramReadsAnyUsageTableAndWordsTheOptimizePrompt(t *testing.T) {
	pool := newFakePool(t)
	home, data := pointedAt(t, pool.URL)
	watched := newWatchedPool(data, home, "")
	if table := watched.usage(context.Background(), "month", "account", "cost", ""); !strings.Contains(string(table), "Opus 5.5") {
		t.Fatalf("table %s", table)
	}
	if table := watched.usage(context.Background(), "today", "account", "cost", ""); table != nil {
		t.Fatalf("today %s", table)
	}
	text, err := watched.optimizePrompt(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(text, "- Opus 5.5: $50 (cache writes $0, cache reads $0.50, output $49, input $1), 1.95M tokens, 75% from cache") {
		t.Fatalf("prompt:\n%s", text)
	}
}

func TestTheProgramReadsEachAccountsRequestsByTheHour(t *testing.T) {
	pool := newFakePool(t)
	home, data := pointedAt(t, pool.URL)
	history := poolProvider(newWatchedPool(data, home, ""), "", "oneclaude", "oneclaude").methods["history"]
	if history == nil {
		t.Fatal("oneclaude/Pool has no history")
	}
	asked := func() string {
		t.Helper()
		answer, err := history(context.Background(), nil)
		if err != nil {
			t.Fatal(err)
		}
		return mustJSON(answer)
	}
	if got := asked(); got != servedHistory {
		t.Fatalf("history %s", got)
	}
	pool.Close()
	if got := asked(); got != "null" {
		t.Fatalf("with the proxy down %s", got)
	}
}

func TestMoneyAndTokenCountWriteAsTheAccountsViewDoes(t *testing.T) {
	for given, want := range map[float64]string{0.001: "$0", 0.42: "$0.42", 1234.4: "$1,234", 1234567: "$1,234,567"} {
		if got := money(given); got != want {
			t.Errorf("money(%v) = %s, want %s", given, got, want)
		}
	}
	for given, want := range map[float64]string{999: "999", 1400000: "1.4M", 32_700_000: "32.7M", 832_000_000: "832M", 1_050_000_000: "1.05B", 1500: "1.5K"} {
		if got := tokenCount(given); got != want {
			t.Errorf("tokenCount(%v) = %s, want %s", given, got, want)
		}
	}
}

// fakeServe is cmod serve's program wire on a unix socket: it opens a
// connection, keeps what the program posts, and hands the program the
// messages a test queues.
type fakeServe struct {
	mu     sync.Mutex
	posted []map[string]any
	queued []any
}

func newFakeServe(t *testing.T) (*fakeServe, string) {
	serve := &fakeServe{}
	folder, err := os.MkdirTemp("/tmp", "oneclaude-serve")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(folder) })
	socket := filepath.Join(folder, "serve.sock")
	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/rpc/connect":
			_, _ = io.WriteString(w, `{"connection":"c1"}`)
		case r.Method == http.MethodPost:
			var message map[string]any
			_ = json.NewDecoder(r.Body).Decode(&message)
			serve.mu.Lock()
			serve.posted = append(serve.posted, message)
			serve.mu.Unlock()
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodGet:
			time.Sleep(20 * time.Millisecond)
			serve.mu.Lock()
			queued := serve.queued
			serve.queued = nil
			serve.mu.Unlock()
			if queued == nil {
				queued = []any{}
			}
			_ = json.NewEncoder(w).Encode(queued)
		}
	})}
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(func() { _ = server.Close() })
	return serve, socket
}

func (s *fakeServe) queue(message any) {
	s.mu.Lock()
	s.queued = append(s.queued, message)
	s.mu.Unlock()
}

func (s *fakeServe) posts() []map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]map[string]any(nil), s.posted...)
}

func (s *fakeServe) postedWith(key string, value any) map[string]any {
	for _, each := range s.posts() {
		if encoded, _ := json.Marshal(each[key]); string(encoded) == mustJSON(value) {
			return each
		}
	}
	return nil
}

func mustJSON(value any) string {
	encoded, _ := json.Marshal(value)
	return string(encoded)
}

func TestTheProgramProvidesOneclaudePoolToCmodServeAndTellsItsListenersEachChange(t *testing.T) {
	pool := newFakePool(t)
	home, data := pointedAt(t, pool.URL)
	serve, socket := newFakeServe(t)
	watched := newWatchedPool(data, home, "")
	provider := poolProvider(watched, socket, "oneclaude", "oneclaude")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go provider.serve(ctx)
	eventually(t, "the provide", func() bool { return serve.postedWith("method", "$/provide") != nil })
	if got := mustJSON(serve.postedWith("method", "$/provide")["params"]); got != `{"interface":"oneclaude/Pool","mod":"oneclaude","program":"oneclaude"}` {
		t.Fatalf("provide %s", got)
	}
	serve.queue(map[string]any{"jsonrpc": "2.0", "id": 7, "method": "$/listen", "params": map[string]any{"id": "l1", "interface": "oneclaude/Pool", "event": "Change", "kind": "on", "matcher": map[string]any{"change": 1}}})
	eventually(t, "the listen's answer", func() bool { return serve.postedWith("id", 7) != nil })
	following(t, watched)
	eventually(t, "the Change", func() bool { return serve.postedWith("method", "$/on") != nil })
	if got := serve.postedWith("method", "$/on")["params"].(map[string]any); got["id"] != "l1" || mustJSON(got["payload"]) != `{"change":1}` {
		t.Fatalf("told %v", got)
	}
	serve.queue(map[string]any{"jsonrpc": "2.0", "id": 8, "method": "oneclaude/Pool.status", "params": []any{}})
	eventually(t, "the status answer", func() bool { return serve.postedWith("id", 8) != nil })
	if got := mustJSON(serve.postedWith("id", 8)["result"]); !strings.Contains(got, `"version":"0.13.11"`) || !strings.Contains(got, `"problem":null`) {
		t.Fatalf("status %s", got)
	}
	serve.queue(map[string]any{"jsonrpc": "2.0", "id": 9, "method": "oneclaude/Pool.retry", "params": []any{map[string]any{"account": "hopper"}}})
	eventually(t, "the retry answer", func() bool { return serve.postedWith("id", 9) != nil })
	if got := mustJSON(serve.postedWith("id", 9)["error"]); !strings.Contains(got, "The proxy holds no account hopper.") {
		t.Fatalf("retry %s", got)
	}
}
