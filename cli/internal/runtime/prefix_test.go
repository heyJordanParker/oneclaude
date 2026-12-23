package runtime

import (
	"net/http"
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
	parentTurn = `{"system":[{"type":"text","text":"Claude Code"}],"messages":[{"role":"user","content":[{"type":"text","text":"read the plan","cache_control":{"type":"ephemeral"}}]}]}`
	forkedTurn = `{"system":[{"type":"text","text":"Claude Code"}],"messages":[{"role":"user","content":[{"type":"text","text":"read the plan"}]},{"role":"assistant","content":"It says ship."},{"role":"user","content":[{"type":"text","text":"then ship","cache_control":{"type":"ephemeral"}}]}]}`
	otherTurn  = `{"system":[{"type":"text","text":"Claude Code"}],"messages":[{"role":"user","content":[{"type":"text","text":"fix the tests","cache_control":{"type":"ephemeral"}}]}]}`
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

	fresh := `{"system":[{"type":"text","text":"Claude Code"}],"messages":[{"role":"user","content":"write the docs"}]}`
	if got := sendPrompt(t, p, "r2", "new", fresh, []string{"roomy", "busy"}, nil); got != "roomy" {
		t.Fatalf("a new conversation went to %s, want roomy, the account with the most quota left", got)
	}
}

// BenchmarkPrefixesOfALongConversation fingerprints a 400 KB conversation,
// about 100K tokens, as long as a Claude Code request runs.
func BenchmarkPrefixesOfALongConversation(b *testing.B) {
	messages := make([]string, 0, 400)
	for i := 0; i < 400; i++ {
		messages = append(messages, `{"role":"user","content":[{"type":"text","text":"`+strings.Repeat("a", 1000)+`"}]}`)
	}
	body := []byte(`{"system":"Claude Code","messages":[` + strings.Join(messages, ",") + `]}`)
	b.SetBytes(int64(len(body)))
	for b.Loop() {
		prefixesOf(body)
	}
}

func TestAPromptIsTheSameWhereverClaudeCodeMarksItsCache(t *testing.T) {
	t.Parallel()
	marked, _ := prefixesOf([]byte(parentTurn))
	moved, _ := prefixesOf([]byte(`{"system":[{"type":"text","text":"Claude Code"}],"messages":[{"role":"user","content":[{"type":"text","text":"read the plan"}]}]}`))
	if len(marked) != 1 || len(moved) != 1 || marked[0] != moved[0] {
		t.Fatal("a block read differently once its cache mark moved")
	}
	if got := string(uncached([]byte(`{"cache_control":{"type":"ephemeral"}, "type":"text","text":"x"}`))); got != `{"type":"text","text":"x"}` {
		t.Fatalf("a block marked first reads %s", got)
	}
}
