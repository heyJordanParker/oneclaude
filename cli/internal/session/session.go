package session

import (
	"bufio"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/heyJordanParker/oneclaude/cli/internal/model"
)

const (
	headerSession   = "X-Claude-Code-Session-Id"
	headerAgent     = "X-Claude-Code-Agent-Id"
	headerAgentType = "X-Claude-Code-Agent-Type"
	headerProject   = "OpenAI-Project"
)

var userIDSession = regexp.MustCompile(`_session_([a-f0-9-]+)$`)

// Identity names one agent: a Claude Code session plus, for a subagent, its
// agent id and the type Claude Code sends, which names a built-in type such
// as Explore and calls every custom one "custom". A program outside Claude Code
// has no session, and can name its Project in the header OpenAI's API reads.
type Identity struct {
	Session string
	Agent   string
	Type    string
	Project string
}

func (i Identity) Key() string {
	if i.Session == "" {
		return ""
	}
	if i.Agent == "" {
		return i.Session
	}
	return i.Session + "/" + i.Agent
}

func (i Identity) Subagent() bool {
	return i.Agent != ""
}

func FromRequest(headers http.Header, body []byte) Identity {
	id := Identity{Session: header(headers, headerSession), Agent: header(headers, headerAgent), Type: header(headers, headerAgentType), Project: header(headers, headerProject)}
	if id.Session == "" {
		id.Session = fromBody(body)
	}
	if id.Agent == "main" {
		id.Agent = ""
	}
	if id.Agent == "" || id.Type == "custom" {
		id.Type = ""
	}
	return id
}

// Records reads the requests Claude Code's transcripts under its projects
// folder record, for the import of the requests from before oneclaude.
type Records struct {
	root string
}

// NewRecords reads the projects folder at root, Claude Code's
// ~/.claude/projects.
func NewRecords(root string) *Records {
	return &Records{root: root}
}

// ClaudeProjects is where Claude Code keeps its transcripts.
func ClaudeProjects() string {
	if dir := os.Getenv("CLAUDE_CONFIG_DIR"); dir != "" {
		return filepath.Join(dir, "projects")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(home, ".claude", "projects")
}

func agentTypeIn(folder string, id Identity) (string, bool) {
	var meta struct {
		AgentType string `json:"agentType"`
	}
	raw, err := os.ReadFile(filepath.Join(folder, id.Session, "subagents", "agent-"+id.Agent+".meta.json"))
	if err != nil || json.Unmarshal(raw, &meta) != nil {
		return "", false
	}
	return meta.AgentType, meta.AgentType != ""
}

// cwdOf reads a transcript's first lines for the working directory the
// session started in.
func cwdOf(transcript string) string {
	f, err := os.Open(transcript)
	if err != nil {
		return ""
	}
	defer f.Close()
	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 64*1024), 16*1024*1024)
	for lines := 0; lines < 50 && scanner.Scan(); lines++ {
		var entry struct {
			Cwd string `json:"cwd"`
		}
		if json.Unmarshal(scanner.Bytes(), &entry) == nil && entry.Cwd != "" {
			return entry.Cwd
		}
	}
	return ""
}

func header(h http.Header, name string) string {
	if v := strings.TrimSpace(h.Get(name)); v != "" {
		return v
	}
	for key, values := range h {
		if strings.EqualFold(key, name) {
			for _, v := range values {
				if v = strings.TrimSpace(v); v != "" {
					return v
				}
			}
		}
	}
	return ""
}

func fromBody(body []byte) string {
	if len(body) == 0 {
		return ""
	}
	var payload struct {
		Metadata struct {
			UserID string `json:"user_id"`
		} `json:"metadata"`
	}
	if json.Unmarshal(body, &payload) != nil || payload.Metadata.UserID == "" {
		return ""
	}
	userID := payload.Metadata.UserID
	if m := userIDSession.FindStringSubmatch(userID); len(m) == 2 {
		return m[1]
	}
	if strings.HasPrefix(userID, "{") {
		var inner struct {
			SessionID string `json:"session_id"`
		}
		if json.Unmarshal([]byte(userID), &inner) == nil {
			return strings.TrimSpace(inner.SessionID)
		}
	}
	return ""
}

type agent struct {
	account  string
	family   model.Family
	lastSeen time.Time
	failedAt time.Time
	finished bool
}

// Agents binds each agent to an account and counts the agents that work on
// each account per model family.
type Agents struct {
	mu     sync.Mutex
	agents map[string]*agent
}

func NewAgents() *Agents {
	return &Agents{agents: map[string]*agent{}}
}

// Bound returns the account an agent sent a request to within ttl.
func (a *Agents) Bound(key string, now time.Time, ttl time.Duration) (string, bool) {
	if key == "" {
		return "", false
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	ag, ok := a.agents[key]
	if !ok || now.Sub(ag.lastSeen) > ttl {
		return "", false
	}
	return ag.account, true
}

// Start binds an agent to the account that takes its request, and counts it as
// working until Finish.
func (a *Agents) Start(key, account string, family model.Family, now time.Time) {
	a.touch(key, account, family, now, true)
}

// Touch keeps what an answer says of an agent. It arrives before or after the
// end of the response, so it never makes a finished agent work again.
func (a *Agents) Touch(key, account string, family model.Family, now time.Time) {
	a.touch(key, account, family, now, false)
}

// Finish ends an agent's turn: it sends nothing until it gets a new message.
// It keeps its account, which holds its cache.
func (a *Agents) Finish(key string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if ag, ok := a.agents[key]; ok {
		ag.finished = true
	}
}

func (a *Agents) touch(key, account string, family model.Family, now time.Time, starts bool) {
	if key == "" {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	ag, ok := a.agents[key]
	if !ok {
		ag = &agent{}
		a.agents[key] = ag
	}
	if account != "" {
		ag.account = account
	}
	if family != "" {
		ag.family = family
	}
	ag.lastSeen = now
	if starts {
		ag.finished = false
	}
}

// Failed marks an agent's failed request and reports whether the agent had
// already failed within the last two minutes, which makes this one a retry.
func (a *Agents) Failed(key string, now time.Time) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	ag, ok := a.agents[key]
	if !ok {
		return false
	}
	retry := !ag.failedAt.IsZero() && now.Sub(ag.failedAt) < 2*time.Minute
	ag.failedAt = now
	return retry
}

func (a *Agents) RecentlyFailed(key string, now time.Time) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	ag, ok := a.agents[key]
	return ok && !ag.failedAt.IsZero() && now.Sub(ag.failedAt) < 2*time.Minute
}

// Pin is one agent's account, saved so a reload of the plugin keeps every
// running conversation on the account that holds its cache.
type Pin struct {
	Key      string       `json:"key"`
	Account  string       `json:"account"`
	Family   model.Family `json:"family,omitempty"`
	LastSeen time.Time    `json:"last_seen"`
	Finished bool         `json:"finished,omitempty"`
}

func (a *Agents) Pins() []Pin {
	a.mu.Lock()
	defer a.mu.Unlock()
	pins := make([]Pin, 0, len(a.agents))
	for key, ag := range a.agents {
		if ag.account != "" {
			pins = append(pins, Pin{Key: key, Account: ag.account, Family: ag.family, LastSeen: ag.lastSeen, Finished: ag.finished})
		}
	}
	sort.Slice(pins, func(i, j int) bool { return pins[i].Key < pins[j].Key })
	return pins
}

// Restore adds saved pins, keeping any agent seen since.
func (a *Agents) Restore(pins []Pin) {
	a.mu.Lock()
	defer a.mu.Unlock()
	for _, pin := range pins {
		if ag, ok := a.agents[pin.Key]; ok && !ag.lastSeen.Before(pin.LastSeen) {
			continue
		}
		a.agents[pin.Key] = &agent{account: pin.Account, family: pin.Family, lastSeen: pin.LastSeen, finished: pin.Finished}
	}
}

// Active counts the agents that work, per account and family. An agent works
// from its request until a response ends its turn. One that was stopped before
// that counts for model.ActiveWindow after its last request.
func (a *Agents) Active(now time.Time) map[string]map[model.Family]int {
	a.mu.Lock()
	defer a.mu.Unlock()
	out := map[string]map[model.Family]int{}
	for key, ag := range a.agents {
		age := now.Sub(ag.lastSeen)
		if age > 24*time.Hour {
			delete(a.agents, key)
			continue
		}
		if ag.finished || age > model.ActiveWindow || ag.account == "" {
			continue
		}
		if out[ag.account] == nil {
			out[ag.account] = map[model.Family]int{}
		}
		out[ag.account][ag.family]++
	}
	return out
}
