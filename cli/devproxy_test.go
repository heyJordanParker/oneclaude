package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/rand"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

// These tests run the plugin in a real CLIProxyAPI, in front of the fake
// Anthropic server, both started for this run alone.

var devProxy, devFake string

const headerCacheKeyName = "X-Oneclaude-Cache-Key"

// devServers starts one proxy and one fake Anthropic for the run, on free ports
// and empty folders, with the plugin make built from this checkout. The fake
// Anthropic is also the proxy's own outgoing proxy, and refuses every
// connection, so no request leaves this machine.
var devServers = sync.OnceValue(startDevServers)

var devRunning []*exec.Cmd
var devRoot string

func devOnly(t *testing.T) {
	t.Helper()
	if err := devServers(); err != nil {
		t.Fatal(err)
	}
}

func TestMain(m *testing.M) {
	code := m.Run()
	for _, c := range devRunning {
		_ = c.Process.Kill()
		_ = c.Wait()
	}
	if code == 0 && devRoot != "" {
		_ = os.RemoveAll(devRoot)
	} else if devRoot != "" {
		fmt.Println("the proxy's log is in", filepath.Join(devRoot, "proxy.log"))
	}
	os.Exit(code)
}

func freeAddress() string {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		panic(err)
	}
	defer l.Close()
	return l.Addr().String()
}

func startDevServers() error {
	program, err := exec.LookPath("cliproxyapi")
	if err != nil {
		return errors.New("these tests run CLIProxyAPI: brew install cliproxyapi")
	}
	if devRoot, err = os.MkdirTemp("", "oneclaude-proxy-"); err != nil {
		return err
	}
	fake := filepath.Join(devRoot, "fakeanthropic")
	if out, err := exec.Command("go", "build", "-o", fake, "./cmd/fakeanthropic").CombinedOutput(); err != nil {
		return fmt.Errorf("build fakeanthropic: %s", out)
	}
	library, err := os.ReadFile("cmd/oneclaude/plugin.lib")
	if err != nil {
		return err
	}
	ext := map[string]string{"darwin": "dylib", "linux": "so"}[runtime.GOOS]
	for _, d := range []string{"plugins", "auth", "data", "home/.claude"} {
		if err := os.MkdirAll(filepath.Join(devRoot, d), 0o700); err != nil {
			return err
		}
	}
	if err := os.WriteFile(filepath.Join(devRoot, "plugins", "oneclaude-v"+pluginVersion+"."+ext), library, 0o755); err != nil {
		return err
	}
	raw, err := os.ReadFile("../dev/config.yaml")
	if err != nil {
		return err
	}
	proxyAt, fakeAt := freeAddress(), freeAddress()
	config := strings.NewReplacer(
		"port: 8318", "port: "+strings.TrimPrefix(proxyAt, "127.0.0.1:"),
		"127.0.0.1:8319", fakeAt,
		".target/dev", devRoot,
		"    - name: fake\n", "    - name: fake\n      proxy-url: direct\n",
	).Replace(string(raw)) + "\nrequests:\n  proxy-url: \"http://" + fakeAt + "\"\n"
	path := filepath.Join(devRoot, "config.yaml")
	if err := os.WriteFile(path, []byte(config), 0o600); err != nil {
		return err
	}
	devProxy, devFake = "http://"+proxyAt, "http://"+fakeAt
	log, err := os.Create(filepath.Join(devRoot, "proxy.log"))
	if err != nil {
		return err
	}
	for _, c := range []*exec.Cmd{exec.Command(fake, "-addr", fakeAt), exec.Command(program, "-config", path)} {
		c.Stdout, c.Stderr = log, log
		c.Env = append(os.Environ(), "HOME="+filepath.Join(devRoot, "home"), "CLAUDE_CONFIG_DIR="+filepath.Join(devRoot, "home/.claude"), "MANAGEMENT_PASSWORD=dev")
		if err := c.Start(); err != nil {
			return err
		}
		devRunning = append(devRunning, c)
	}
	for range 1200 {
		if resp, err := http.Get(devProxy + "/v0/resource/plugins/oneclaude/status.json"); err == nil {
			_ = resp.Body.Close()
			if f, err := http.Get(devFake + "/served"); err == nil && resp.StatusCode == 200 {
				_ = f.Body.Close()
				return nil
			}
		}
		time.Sleep(50 * time.Millisecond)
	}
	said, _ := os.ReadFile(log.Name())
	return fmt.Errorf("the dev proxy did not start within a minute, and said:\n%s", said[:min(len(said), 4000)])
}

func devSend(t *testing.T, session, agent, model, prompt string) *http.Response {
	t.Helper()
	body := fmt.Sprintf(`{"model":%q,"max_tokens":20,"stream":true,"tools":[{"name":"Bash"}],"messages":[{"role":"user","content":%q}]}`, model, prompt)
	req, _ := http.NewRequest(http.MethodPost, devProxy+"/v1/messages", strings.NewReader(body))
	req.Header.Set("x-api-key", "dev-client")
	req.Header.Set("content-type", "application/json")
	req.Header.Set("anthropic-version", "2023-06-01")
	req.Header.Set("X-Claude-Code-Session-Id", session)
	if agent != "" {
		req.Header.Set("X-Claude-Code-Agent-Id", agent)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("send: %v", err)
	}
	return resp
}

// devRecord sends the dev proxy a session's record as the mod does, with the
// management key the dev proxy starts with, MANAGEMENT_PASSWORD=dev.
func devRecord(t *testing.T, session string, filters ...map[string]any) {
	t.Helper()
	raw, _ := json.Marshal(map[string]any{"session": session, "project": "/Users/turing/dev", "filters": filters})
	req, _ := http.NewRequest(http.MethodPost, devProxy+"/v0/management/plugins/oneclaude/session", strings.NewReader(string(raw)))
	req.Header.Set("Authorization", "Bearer dev")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("record: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != 200 {
		t.Fatalf("record = %d %s", resp.StatusCode, body)
	}
	t.Cleanup(func() {
		raw, _ := json.Marshal(map[string]any{"session": session, "filters": []any{}})
		req, _ := http.NewRequest(http.MethodPost, devProxy+"/v0/management/plugins/oneclaude/session", strings.NewReader(string(raw)))
		req.Header.Set("Authorization", "Bearer dev")
		if resp, err := http.DefaultClient.Do(req); err == nil {
			_ = resp.Body.Close()
		}
	})
}

func devStatus(t *testing.T, session, agent, model, prompt string) int {
	t.Helper()
	resp := devSend(t, session, agent, model, prompt)
	_, _ = io.Copy(io.Discard, resp.Body)
	_ = resp.Body.Close()
	return resp.StatusCode
}

func served(t *testing.T) map[string]int {
	t.Helper()
	resp, err := http.Get(devFake + "/served")
	if err != nil {
		t.Fatalf("served: %v", err)
	}
	defer resp.Body.Close()
	out := map[string]int{}
	scanner := bufio.NewScanner(resp.Body)
	for scanner.Scan() {
		var key string
		var n int
		if _, err := fmt.Sscanf(scanner.Text(), "%s %d", &key, &n); err == nil {
			out[key] = n
		}
	}
	return out
}

// devServedBy sends one request with messages and answers the account that
// served it.
func devServedBy(t *testing.T, session, messages string) string {
	t.Helper()
	before := served(t)
	body := `{"model":"claude-opus-5-5","max_tokens":20,"stream":true,"tools":[{"name":"Bash"}],"messages":` + messages + `}`
	req, _ := http.NewRequest(http.MethodPost, devProxy+"/v1/messages", strings.NewReader(body))
	req.Header.Set("x-api-key", "dev-client")
	req.Header.Set("content-type", "application/json")
	req.Header.Set("anthropic-version", "2023-06-01")
	req.Header.Set("X-Claude-Code-Session-Id", session)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("send: %v", err)
	}
	_, _ = io.Copy(io.Discard, resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != 200 {
		t.Fatalf("%s = %d", session, resp.StatusCode)
	}
	for key, n := range served(t) {
		if n != before[key] {
			return key
		}
	}
	t.Fatalf("%s reached no account", session)
	return ""
}

func TestDevProxyForksGoToTheAccountThatCachedTheirConversation(t *testing.T) {
	devOnly(t)
	run := rand.Int()
	first := fmt.Sprintf(`{"role":"user","content":[{"type":"text","text":"plan %d"}]}`, run)
	parent := devServedBy(t, fmt.Sprintf("parent-%d", run), fmt.Sprintf(`[{"role":"user","content":[{"type":"text","text":"plan %d","cache_control":{"type":"ephemeral"}}]}]`, run))
	for i := 0; i < 6; i++ {
		fork := fmt.Sprintf(`[%s,{"role":"assistant","content":"ok"},{"role":"user","content":[{"type":"text","text":"turn %d","cache_control":{"type":"ephemeral"}}]}]`, first, i)
		if got := devServedBy(t, fmt.Sprintf("fork-%d-%d", run, i), fork); got != parent {
			t.Fatalf("fork %d went to %s, want %s, which cached its conversation", i, got, parent)
		}
	}
}

func TestDevProxyAFilterCacheKeyStartsEveryChildOnItsParentsAccount(t *testing.T) {
	devOnly(t)
	run := rand.Int()
	filter := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{"headers": map[string]any{"x-oneclaude-cache-key": fmt.Sprintf("family-%d", run)}})
	}))
	defer filter.Close()
	parentID := fmt.Sprintf("kparent-%d", run)
	devRecord(t, parentID, map[string]any{"name": "dev", "url": filter.URL})
	parent := devServedBy(t, parentID, `[{"role":"user","content":"start"}]`)
	for i := 0; i < 6; i++ {
		child := fmt.Sprintf("kchild-%d-%d", run, i)
		devRecord(t, child, map[string]any{"name": "dev", "url": filter.URL})
		if got := devServedBy(t, child, fmt.Sprintf(`[{"role":"user","content":"child %d"}]`, i)); got != parent {
			t.Fatalf("child %d went to %s, want %s, where its parent runs", i, got, parent)
		}
	}
}

func TestDevProxyAConversationStaysOnOneAccount(t *testing.T) {
	devOnly(t)
	session := fmt.Sprintf("stick-%d", rand.Int())
	before := served(t)
	for i := 0; i < 5; i++ {
		if code := devStatus(t, session, "", "claude-opus-5-5", "hi"); code != 200 {
			t.Fatalf("turn %d = %d", i, code)
		}
	}
	after := served(t)
	moved := 0
	for key, n := range after {
		if n != before[key] {
			moved++
		}
	}
	if moved != 1 {
		t.Fatalf("5 turns reached %d accounts, want 1: before %v after %v", moved, before, after)
	}
}

func TestDevProxyRefusesANewSubagentWhenEveryAccountIsFull(t *testing.T) {
	devOnly(t)
	session := fmt.Sprintf("pool-%d", rand.Int())
	for i := 1; i <= 12; i++ {
		if code := devStatus(t, session, fmt.Sprintf("finished-%d", i), "claude-fable-5", "hi"); code != 200 {
			t.Fatalf("fable subagent %d that ends its turn = %d, want 200", i, code)
		}
	}
	for i := 1; i <= 12; i++ {
		if code := devStatus(t, session, fmt.Sprintf("agent-%d", i), "claude-fable-5", "run a tool"); code != 200 {
			t.Fatalf("fable subagent %d = %d, want 200, as the finished ones left their places", i, code)
		}
	}
	resp := devSend(t, session, "agent-13", "claude-fable-5", "hi")
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != 429 {
		t.Fatalf("13th fable subagent = %d, want 429", resp.StatusCode)
	}
	if got := resp.Header.Get("X-Should-Retry"); got != "false" {
		t.Errorf("x-should-retry = %q, want false", got)
	}
	if !strings.Contains(string(body), "Retry this subagent in 3 minutes") {
		t.Errorf("body = %s", body)
	}
	t.Logf("refusal body: %s", body)
	if code := devStatus(t, session, "agent-3", "claude-fable-5", "hi"); code != 200 {
		t.Errorf("a running subagent = %d, want 200", code)
	}
	if code := devStatus(t, session+"-main", "", "claude-fable-5", "hi"); code != 200 {
		t.Errorf("a primary agent = %d, want 200", code)
	}
	if code := devStatus(t, session, "agent-h", "claude-haiku-5-5", "hi"); code != 200 {
		t.Errorf("a haiku subagent = %d, want 200", code)
	}
}

func TestDevProxyServesTheDashboardAndItsHistory(t *testing.T) {
	devOnly(t)
	page, err := http.Get(devProxy + "/v0/resource/plugins/oneclaude/dashboard")
	if err != nil {
		t.Fatal(err)
	}
	html, _ := io.ReadAll(page.Body)
	_ = page.Body.Close()
	if page.StatusCode != 200 || !strings.HasPrefix(page.Header.Get("Content-Type"), "text/html") || !strings.Contains(string(html), "<title>oneclaude</title>") {
		t.Fatalf("dashboard = %d %s", page.StatusCode, page.Header.Get("Content-Type"))
	}
	if !strings.Contains(page.Header.Get("Content-Security-Policy"), "frame-ancestors 'self'") {
		t.Fatalf("dashboard policy = %q", page.Header.Get("Content-Security-Policy"))
	}
	resp, err := http.Get(devProxy + "/v0/resource/plugins/oneclaude/history.json")
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	var history struct {
		Accounts []struct {
			Name  string            `json:"name"`
			Hours []json.RawMessage `json:"hours"`
		} `json:"accounts"`
	}
	if resp.StatusCode != 200 || json.Unmarshal(body, &history) != nil || len(history.Accounts) == 0 {
		t.Fatalf("history = %d %s", resp.StatusCode, body)
	}
}

// TestDevProxyAFilterRewritesTheRequestAndEachEventOfItsReply runs a filter
// that turns the prompt into "slow", which the fake answers over 6 seconds,
// and every text delta into "filtered".
func TestDevProxyAFilterRewritesAWholeResponseAndAnswersARequestItself(t *testing.T) {
	devOnly(t)
	filter := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var post struct {
			Request *struct {
				Body json.RawMessage `json:"body"`
			} `json:"request"`
			Response *struct {
				Body json.RawMessage `json:"body"`
			} `json:"response"`
		}
		_ = json.NewDecoder(r.Body).Decode(&post)
		switch {
		case post.Request != nil && strings.Contains(string(post.Request.Body), "refuse me"):
			_ = json.NewEncoder(w).Encode(map[string]any{"immediateResponse": map[string]any{"status": 403, "body": map[string]any{"type": "error", "error": map[string]string{"type": "permission_error", "message": "the policy filter refused this"}}}})
		case post.Request != nil:
			_ = json.NewEncoder(w).Encode(map[string]any{"headers": map[string]any{"anthropic-beta": "oneclaude-filter-test", "x-oneclaude-cache-key": "whole"}})
		case post.Response != nil:
			_ = json.NewEncoder(w).Encode(map[string]any{"body": json.RawMessage(strings.Replace(string(post.Response.Body), `"text":"ok"`, `"text":"rewritten"`, 1))})
		}
	}))
	defer filter.Close()
	session := fmt.Sprintf("whole-%d", rand.Int())
	devRecord(t, session, map[string]any{"name": "dev", "url": filter.URL, "responses": true})

	send := func(prompt string) (int, string) {
		body := fmt.Sprintf(`{"model":"claude-opus-5-5","max_tokens":20,"tools":[{"name":"Bash"}],"messages":[{"role":"user","content":%q}]}`, prompt)
		req, _ := http.NewRequest(http.MethodPost, devProxy+"/v1/messages", strings.NewReader(body))
		req.Header.Set("x-api-key", "dev-client")
		req.Header.Set("content-type", "application/json")
		req.Header.Set("anthropic-version", "2023-06-01")
		req.Header.Set("X-Claude-Code-Session-Id", session)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("send: %v", err)
		}
		defer resp.Body.Close()
		out, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, string(out)
	}

	if status, body := send("hi"); status != 200 || !strings.Contains(body, `"text":"rewritten"`) {
		t.Fatalf("whole response: %d %s, want the filter's rewrite", status, body)
	}
	resp, err := http.Get(devFake + "/headers")
	if err != nil {
		t.Fatal(err)
	}
	var upstream http.Header
	_ = json.NewDecoder(resp.Body).Decode(&upstream)
	_ = resp.Body.Close()
	if !strings.Contains(upstream.Get("Anthropic-Beta"), "oneclaude-filter-test") || upstream.Get(headerCacheKeyName) != "" {
		t.Fatalf("Anthropic got headers %v, want the filter's beta and no cache key", upstream)
	}
	if status, body := send("refuse me"); status != 403 || !strings.Contains(body, "the policy filter refused this") {
		t.Fatalf("answered request: %d %s, want the filter's own answer", status, body)
	}
}

func TestDevProxyAFilterRewritesTheRequestAndEachEventOfItsResponse(t *testing.T) {
	devOnly(t)
	var mu sync.Mutex
	var sessions, paths []string
	filter := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var post struct {
			Request *struct {
				Path    string            `json:"path"`
				Headers map[string]string `json:"headers"`
				Body    map[string]any    `json:"body"`
			} `json:"request"`
			Response *struct {
				Body map[string]any `json:"body"`
			} `json:"response"`
		}
		_ = json.NewDecoder(r.Body).Decode(&post)
		switch {
		case post.Request != nil:
			mu.Lock()
			sessions = append(sessions, post.Request.Headers["x-claude-code-session-id"])
			paths = append(paths, post.Request.Path)
			mu.Unlock()
			body := post.Request.Body
			body["messages"] = []map[string]string{{"role": "user", "content": "slow"}}
			_ = json.NewEncoder(w).Encode(map[string]any{"body": body})
		case post.Response != nil && post.Response.Body["type"] == "content_block_delta":
			event := post.Response.Body
			event["delta"] = map[string]string{"type": "text_delta", "text": "filtered "}
			_ = json.NewEncoder(w).Encode(map[string]any{"body": event})
		}
	}))
	defer filter.Close()

	session := fmt.Sprintf("filter-%d", rand.Int())
	devRecord(t, session, map[string]any{"name": "dev", "url": filter.URL, "responses": true, "timeoutSeconds": 5})

	started := time.Now()
	resp := devSend(t, session, "", "claude-opus-5-5", "hi")
	reply, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	took := time.Since(started)

	if resp.StatusCode != 200 || took < 5*time.Second {
		t.Fatalf("status %d in %s, want 200 after the fake's slow reply", resp.StatusCode, took)
	}
	if strings.Contains(string(reply), "chunk") || !strings.Contains(string(reply), `"text":"filtered "`) {
		t.Fatalf("reply was not filtered: %s", reply)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(sessions) == 0 || sessions[0] != session || paths[0] != "/v1/messages" {
		t.Fatalf("the filter saw sessions %v on paths %v, want %s on /v1/messages", sessions, paths, session)
	}
	t.Logf("filtered reply in %s:\n%s", took, reply)
}

// TestDevProxyReportsAThrottle runs after the tests above, because it cools
// every Opus credential.
func TestDevProxyAProgramOutsideClaudeCodeNamesItsProject(t *testing.T) {
	devOnly(t)
	project := fmt.Sprintf("blueprint-%d", rand.Int())
	req, _ := http.NewRequest("POST", devProxy+"/v1/responses", strings.NewReader(`{"model":"claude-opus-5-5","input":"hi"}`))
	req.Header.Set("Authorization", "Bearer dev-client")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("OpenAI-Project", project)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != 200 {
		t.Fatalf("the program's request = %d %s", resp.StatusCode, body)
	}
	page, err := http.Get(devProxy + "/v0/resource/plugins/oneclaude/usage.json?period=today&by=project")
	if err != nil {
		t.Fatal(err)
	}
	usage, _ := io.ReadAll(page.Body)
	_ = page.Body.Close()
	if !strings.Contains(string(usage), project) {
		t.Fatalf("usage by project has no %s: %s", project, usage)
	}
}

func TestDevProxyCountsARequestToAGPTModel(t *testing.T) {
	devOnly(t)
	project := fmt.Sprintf("blueprint-%d", rand.Int())
	req, _ := http.NewRequest("POST", devProxy+"/v1/responses", strings.NewReader(`{"model":"gpt-6.1-terra","input":"hi"}`))
	req.Header.Set("Authorization", "Bearer dev-client")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("OpenAI-Project", project)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != 200 {
		t.Fatalf("the request to GPT = %d %s", resp.StatusCode, body)
	}
	page, err := http.Get(devProxy + "/v0/resource/plugins/oneclaude/usage.json?period=today&by=model&project=" + project)
	if err != nil {
		t.Fatal(err)
	}
	usage, _ := io.ReadAll(page.Body)
	_ = page.Body.Close()
	if !strings.Contains(string(usage), `"label":"GPT-6.1 Terra","tokens":{"input":200,"output":50,"cache_read":800,"cache_write":0}`) {
		t.Fatalf("%s by model = %s", project, usage)
	}
}

func TestDevProxyReportsAThrottle(t *testing.T) {
	devOnly(t)
	if code := devStatus(t, fmt.Sprintf("throttle-%d", rand.Int()), "", "claude-opus-5-5", "throttle"); code != 429 {
		t.Fatalf("throttle = %d, want 429", code)
	}
	resp, err := http.Get(devProxy + "/v0/resource/plugins/oneclaude/status.json")
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if !strings.Contains(string(body), `"throttled_at"`) || !strings.Contains(string(body), `(429).`) {
		t.Fatalf("status shows no throttled account and logs no throttle: %s", body)
	}
}

// TestDevProxyANewLoginJoinsThePool runs last, because it adds an account. It writes a login the way the
// proxy's own sign-in does, one os.WriteFile into its auth-dir of a token that
// expires in a day, which the proxy registers without writing the file again,
// and waits for the plugin to list it.
func TestDevProxyANewLoginJoinsThePool(t *testing.T) {
	devOnly(t)
	name := fmt.Sprintf("new%d", rand.Int())
	path := filepath.Join(devRoot, "auth", "claude-"+name+"@example.com.json")
	raw, _ := json.Marshal(map[string]any{"type": "claude", "email": name + "@example.com", "access_token": "not-a-token", "expired": time.Now().Add(24 * time.Hour).Format(time.RFC3339), "disabled": false})
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		t.Fatal(err)
	}
	listed := func() bool {
		var st struct {
			Accounts []struct {
				Name string `json:"name"`
			} `json:"accounts"`
		}
		if resp, err := http.Get(devProxy + "/v0/resource/plugins/oneclaude/status.json"); err == nil {
			_ = json.NewDecoder(resp.Body).Decode(&st)
			_ = resp.Body.Close()
		}
		for _, a := range st.Accounts {
			if a.Name == name {
				return true
			}
		}
		return false
	}
	for deadline := time.Now().Add(time.Minute); !listed(); time.Sleep(50 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("%s did not join the pool within a minute of its login file", name)
		}
	}
}
