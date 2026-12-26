package runtime

import (
	"encoding/json"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sync"
	"time"

	"github.com/heyJordanParker/oneclaude/cli/internal/usage"
)

// A sessionRecord is what a session's oneclaude mod tells the pool about it,
// from whichever machine it runs on: the checkout it runs in, the type of each
// subagent it started, by agent id, and the filters its mods added, in order.
// Claude Code's requests name the session and the agent, but not the folder,
// nor a custom agent's type.
type sessionRecord struct {
	Session string            `json:"session"`
	Project string            `json:"project"`
	Agents  map[string]string `json:"agents,omitempty"`
	Filters []Filter          `json:"filters"`
}

const (
	// recordsFolder is not sessions, because cmod keeps its own files in the
	// sessions folder of each mod's data, and deletes every other one there a
	// day after its last change.
	recordsFolder = "records"
	// oldRecordsFolder held the records before 0.16.5.
	oldRecordsFolder = "sessions"
	// recordsKept is how long a session's record outlives its last change.
	recordsKept = 30 * 24 * time.Hour
)

var sessionName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]*$`)

// recordSet holds every session's record, each also in its own file in the
// data folder, so a reload of the plugin keeps them.
type recordSet struct {
	mu      sync.Mutex
	dir     string
	records map[string]sessionRecord
}

// load reads the records in dir, and deletes the ones of sessions that ended
// long ago.
func (s *recordSet) load(dir string, now time.Time) {
	records := map[string]sessionRecord{}
	folder := filepath.Join(dir, recordsFolder)
	moveRecords(filepath.Join(dir, oldRecordsFolder), folder)
	entries, _ := os.ReadDir(folder)
	for _, entry := range entries {
		path := filepath.Join(folder, entry.Name())
		info, err := entry.Info()
		if err != nil {
			continue
		}
		if now.Sub(info.ModTime()) > recordsKept {
			_ = os.Remove(path)
			continue
		}
		var r sessionRecord
		if usage.ReadJSON(path, &r) == nil && r.Session+".json" == entry.Name() {
			records[r.Session] = r
		}
	}
	s.mu.Lock()
	s.dir, s.records = dir, records
	s.mu.Unlock()
}

// moveRecords moves the records in from to folder, and leaves the files cmod
// keeps there.
func moveRecords(from, folder string) {
	entries, _ := os.ReadDir(from)
	for _, entry := range entries {
		var r sessionRecord
		path := filepath.Join(from, entry.Name())
		if usage.ReadJSON(path, &r) != nil || r.Session == "" || r.Session+".json" != entry.Name() {
			continue
		}
		_ = os.MkdirAll(folder, 0o700)
		_ = os.Rename(path, filepath.Join(folder, entry.Name()))
	}
}

func (s *recordSet) of(sessionID string) sessionRecord {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.records[sessionID]
}

// save keeps a session's record. The agents of its earlier record stay, as an
// agent's type never changes, so a mod that reloaded loses none.
func (s *recordSet) save(r sessionRecord) error {
	s.mu.Lock()
	if s.records == nil {
		s.records = map[string]sessionRecord{}
	}
	agents := maps.Clone(s.records[r.Session].Agents)
	if agents == nil {
		agents = map[string]string{}
	}
	maps.Copy(agents, r.Agents)
	r.Agents = agents
	s.records[r.Session] = r
	dir := s.dir
	s.mu.Unlock()
	if dir == "" {
		return nil
	}
	return usage.WriteJSON(filepath.Join(dir, recordsFolder, r.Session+".json"), r)
}

// sessionRoute keeps the record a session's mod sends, and refuses one with a
// filter that can't run, naming what keeps it from running.
func (p *Plugin) sessionRoute(body []byte) ManagementResponse {
	var r sessionRecord
	if json.Unmarshal(body, &r) != nil || !sessionName.MatchString(r.Session) {
		return jsonResponse(http.StatusBadRequest, map[string]string{"error": "a session record needs its session id"})
	}
	for _, f := range r.Filters {
		if problem := f.problem(); problem != "" {
			return jsonResponse(http.StatusBadRequest, map[string]string{"error": problem})
		}
	}
	if err := p.sessions.save(r); err != nil {
		return jsonResponse(http.StatusInternalServerError, map[string]string{"error": err.Error()})
	}
	return jsonResponse(http.StatusOK, map[string]string{"status": "ok"})
}

// labelsOf are an agent's type and its session's project, the name of the
// checkout it runs in, as Usage counts them. A main session's type is empty.
func (p *Plugin) labelsOf(sessionID, agentID, agentType string) (string, string) {
	r := p.sessions.of(sessionID)
	if agentID != "" && agentType == "" {
		agentType = r.Agents[agentID]
	}
	if r.Project == "" {
		return agentType, ""
	}
	return agentType, filepath.Base(r.Project)
}

// folderOf is the full path of the folder a request's session runs in, while
// its record keeps the folder the request was counted under.
func (p *Plugin) folderOf(line requestLine) string {
	folder := p.sessions.of(line.Session).Project
	if line.Project == "" || filepath.Base(folder) != line.Project {
		return ""
	}
	return folder
}
