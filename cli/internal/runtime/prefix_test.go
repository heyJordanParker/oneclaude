package runtime

import (
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"
)

// sendPrompt runs one request with a body, the way the proxy does.
func sendPrompt(t *testing.T, p *Plugin, rid, session, body string, accounts []string, replyHeaders http.Header) string {
	t.Helper()
	in := call[RequestInterceptResponse](t, p, MethodRequestInterceptBefore, RequestInterceptRequest{RequestID: "client-" + rid, TraceID: rid, Model: "claude-opus-5-5", Headers: agentHeaders(session, ""), Body: []byte(body)})
	var cands []SchedulerAuthCandidate
	for _, a := range accounts {
		cands = append(cands, SchedulerAuthCandidate{ID: a, Provider: "claude"})
	}
	pick := call[SchedulerPickResponse](t, p, MethodSchedulerPick, SchedulerPickRequest{Provider: "claude", Model: "claude-opus-5-5", Options: SchedulerOptions{Headers: in.Headers}, Candidates: cands})
	call[struct{}](t, p, MethodUsageHandle, UsageRecord{RequestID: "attempt-" + rid, TraceID: rid, Provider: "claude", Model: "claude-opus-5-5", AuthID: pick.AuthID, ResponseHeaders: replyHeaders})
	return pick.AuthID
}

const (
	parentTurn = `{"tools":[{"name":"Bash"}],"system":[{"type":"text","text":"Claude Code"}],"messages":[{"role":"user","content":[{"type":"text","text":"read the plan","cache_control":{"type":"ephemeral"}}]}]}`
	forkedTurn = `{"tools":[{"name":"Bash"}],"system":[{"type":"text","text":"Claude Code"}],"messages":[{"role":"user","content":[{"type":"text","text":"read the plan"}]},{"role":"assistant","content":"It says ship."},{"role":"user","content":[{"type":"text","text":"then ship","cache_control":{"type":"ephemeral"}}]}]}`
	otherTurn  = `{"tools":[{"name":"Bash"}],"system":[{"type":"text","text":"Claude Code"}],"messages":[{"role":"user","content":[{"type":"text","text":"fix the tests","cache_control":{"type":"ephemeral"}}]}]}`
)

func TestAForkGoesToTheAccountThatCachedItsConversation(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	sendPrompt(t, p, "r0", "s0", otherTurn, []string{"roomy"}, weekly(0.1, 6*24*time.Hour))
	sendPrompt(t, p, "r1", "parent", parentTurn, []string{"busy"}, weekly(0.7, 6*24*time.Hour))

	if got := sendPrompt(t, p, "r2", "fork", forkedTurn, []string{"roomy", "busy"}, nil); got != "busy" {
		t.Fatalf("the fork went to %s, want busy, which cached its conversation", got)
	}
}

func TestAConversationThatSharesOnlyTheSystemPromptGoesWhereTheSharesSay(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	sendPrompt(t, p, "r0", "s0", otherTurn, []string{"roomy"}, weekly(0.1, 6*24*time.Hour))
	sendPrompt(t, p, "r1", "parent", parentTurn, []string{"busy"}, weekly(0.7, 6*24*time.Hour))

	fresh := `{"tools":[{"name":"Bash"}],"system":[{"type":"text","text":"Claude Code"}],"messages":[{"role":"user","content":"write the docs"}]}`
	if got := sendPrompt(t, p, "r2", "new", fresh, []string{"roomy", "busy"}, nil); got != "roomy" {
		t.Fatalf("a new conversation went to %s, want roomy, the account with the most quota left", got)
	}
}

// turn is a request whose messages are text blocks, with the cache marked
// after the shared view and at the newest block, as totalrecall sends it.
func turn(view string, steps ...string) string {
	body := `{"tools":[{"name":"Bash"}],"system":"Claude Code","messages":[{"role":"user","content":[{"type":"text","text":"` + view + `","cache_control":{"type":"ephemeral"}}`
	for i, step := range steps {
		body += `,{"type":"text","text":"` + step + `"`
		if i == len(steps)-1 {
			body += `,"cache_control":{"type":"ephemeral"}`
		}
		body += `}`
	}
	return body + `]}]}`
}

func TestAWarmConversationGoesToTheAccountThatCachedMoreOfItsPrompt(t *testing.T) {
	t.Parallel()
	both := []string{"home", "away"}
	p := newTestPlugin(t, enabled)
	sendPrompt(t, p, "r0", "sibling", turn("view 1", "a"), []string{"home"}, weekly(0.1, 6*24*time.Hour))
	sendPrompt(t, p, "r1", "strayed", turn("view 1", "b"), []string{"away"}, weekly(0.1, 6*24*time.Hour))

	if got := sendPrompt(t, p, "r2", "strayed", turn("view 1", "b", "b2"), both, nil); got != "away" {
		t.Fatalf("mid turn it went to %s, want away, which cached its last step", got)
	}
	if got := sendPrompt(t, p, "r3", "strayed", turn("view 1", "c"), both, nil); got != "away" {
		t.Fatalf("with the view on both accounts it went to %s, want away, where it runs", got)
	}
	sendPrompt(t, p, "r4", "sibling", turn("view 2", "d"), both, nil)
	if got := sendPrompt(t, p, "r5", "strayed", turn("view 2", "e"), both, nil); got != "home" {
		t.Fatalf("its next turn went to %s, want home, the only account that cached the new view", got)
	}
}

func TestAConversationStaysWhenAnotherModelCachedItsPromptElsewhere(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	onModel := func(model, body string) string { return `{"model":"` + model + `",` + body[1:] }
	sendPrompt(t, p, "r0", "s1", onModel("claude-opus-5-5", turn("view 1", "a")), []string{"home"}, weekly(0.1, 6*24*time.Hour))
	sendPrompt(t, p, "r1", "s2", onModel("claude-opus-5-6", turn("view 1", "b")), []string{"away"}, weekly(0.1, 6*24*time.Hour))
	sendPrompt(t, p, "r2", "s1", onModel("claude-opus-5-5", turn("view 2", "c")), []string{"home"}, nil)

	if got := sendPrompt(t, p, "r3", "s2", onModel("claude-opus-5-6", turn("view 2", "d")), []string{"home", "away"}, nil); got != "away" {
		t.Fatalf("it went to %s, want away: home cached the view for another model", got)
	}
}

func TestAConversationStaysWhenTheAccountThatCachedItsPromptIsFull(t *testing.T) {
	t.Parallel()
	p := newTestPlugin(t, enabled)
	sendPrompt(t, p, "r0", "strayed", turn("view 1", "a"), []string{"away"}, weekly(0.1, 6*24*time.Hour))
	for i := range 19 {
		n := strconv.Itoa(i)
		sendPrompt(t, p, "full"+n, "sibling"+n, turn("view 2", "b"+n), []string{"home"}, weekly(0.1, 6*24*time.Hour))
	}

	if got := sendPrompt(t, p, "r1", "strayed", turn("view 2", "c"), []string{"home", "away"}, nil); got != "away" {
		t.Fatalf("it went to %s, want away: home runs its limit of 19 Opus agents", got)
	}
}

// BenchmarkPrefixesOfALongConversation fingerprints a 400 KB conversation,
// about 100K tokens, as long as a Claude Code request runs.
func BenchmarkPrefixesOfALongConversation(b *testing.B) {
	messages := make([]string, 0, 400)
	for i := 0; i < 400; i++ {
		messages = append(messages, `{"role":"user","content":[{"type":"text","text":"`+strings.Repeat("a", 1000)+`"}]}`)
	}
	body := []byte(`{"tools":[{"name":"Bash"}],"system":"Claude Code","messages":[` + strings.Join(messages, ",") + `]}`)
	b.SetBytes(int64(len(body)))
	for b.Loop() {
		prefixesOf(body)
	}
}

func TestAPromptIsTheSameWhereverClaudeCodeMarksItsCache(t *testing.T) {
	t.Parallel()
	marked, _ := prefixesOf([]byte(parentTurn))
	moved, _ := prefixesOf([]byte(`{"tools":[{"name":"Bash"}],"system":[{"type":"text","text":"Claude Code"}],"messages":[{"role":"user","content":[{"type":"text","text":"read the plan"}]}]}`))
	if len(marked) != 1 || len(moved) != 1 || marked[0] != moved[0] {
		t.Fatal("a block read differently once its cache mark moved")
	}
	if got := string(uncached([]byte(`{"cache_control":{"type":"ephemeral"}, "type":"text","text":"x"}`))); got != `{"type":"text","text":"x"}` {
		t.Fatalf("a block marked first reads %s", got)
	}
}
