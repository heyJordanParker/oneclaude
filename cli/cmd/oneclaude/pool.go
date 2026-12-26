package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// poolInterface is the interface oneclaude's program provides for every app
// on the computer: what the pool line and the Accounts view show, and the
// actions they offer.
const poolInterface = "oneclaude/Pool"

const localPool = "http://127.0.0.1:8317"

// poolRetries are the waits before the program asks a pool that failed it
// again, as the mod waits for its session record.
var poolRetries = []time.Duration{time.Second, 2 * time.Second, 4 * time.Second, 8 * time.Second, 16 * time.Second}

// poolStatus is the part of the plugin's status the program reads. The
// status itself passes on as the plugin wrote it.
type poolStatus struct {
	Version         string `json:"version"`
	Change          *int64 `json:"change"`
	BlocksChange    *int64 `json:"blocks_change"`
	AnswersWithinMs *int64 `json:"answers_within_ms"`
	ReadsBlocks     bool   `json:"reads_blocks"`
	Accounts        []struct {
		Name      string `json:"name"`
		AuthIndex string `json:"auth_index"`
	} `json:"accounts"`
}

type poolBlock struct {
	Model  string `json:"model,omitempty"`
	Until  string `json:"until"`
	Reason string `json:"reason"`
}

// poolReading is the reading oneclaude/Pool's status answers, as the mod's
// Reading type.
type poolReading struct {
	Status json.RawMessage        `json:"status"`
	Blocks map[string][]poolBlock `json:"blocks"`
}

type poolView struct {
	Reading *poolReading `json:"reading"`
	Problem *string      `json:"problem"`
}

// watchedPool follows the pool Claude Code uses on this computer, for every
// session on it, and keeps the latest reading for every caller.
type watchedPool struct {
	data   string
	home   string
	device string
	client *http.Client
	told   func(change *int64)

	mu      sync.Mutex
	view    poolView
	status  poolStatus
	blocked *int64
}

func newWatchedPool(data, home, device string) *watchedPool {
	return &watchedPool{data: data, home: home, device: device, client: &http.Client{}, told: func(*int64) {}}
}

// address is the pool Claude Code's user settings name, read at each ask, so
// a pool the person points Claude Code at later is followed from its next ask.
// It skips the program's own environment, which is whichever session started it.
func (w *watchedPool) address() string {
	if base := strings.TrimRight(settingsBaseURL(w.home), "/"); base != "" {
		return base
	}
	return localPool
}

func (w *watchedPool) key() string {
	text, _ := os.ReadFile(filepath.Join(w.data, keyFile))
	return strings.TrimSpace(string(text))
}

func (w *watchedPool) snapshot() poolView {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.view
}

// follow asks for the status after the change it last saw, so the pool
// answers at its next change, and asks again at each answer. A failed ask
// keeps the last reading with its problem, and asks again after the next of
// poolRetries.
func (w *watchedPool) follow(ctx context.Context) {
	var after *int64
	failures := 0
	for ctx.Err() == nil {
		status, raw, problem := w.ask(ctx, after)
		if problem != "" {
			w.showProblem(problem)
			after = nil
			wait := poolRetries[min(failures, len(poolRetries)-1)]
			failures++
			select {
			case <-ctx.Done():
			case <-time.After(wait):
			}
			continue
		}
		failures = 0
		w.showProblem("")
		if after != nil && status.Change != nil && *status.Change == *after {
			continue
		}
		after = status.Change
		w.show(ctx, status, raw)
		if after == nil {
			select {
			case <-ctx.Done():
			case <-time.After(poolRetries[0]):
			}
		}
	}
}

// ask asks the pool for its status after the change after, from this
// computer, and names the problem when it brings none.
func (w *watchedPool) ask(ctx context.Context, after *int64) (poolStatus, json.RawMessage, string) {
	query := url.Values{}
	if after != nil {
		query.Set("after", fmt.Sprint(*after))
	}
	if w.device != "" {
		query.Set("device", w.device)
	}
	address := w.address() + "/v0/resource/plugins/" + pluginID + "/status.json"
	if len(query) > 0 {
		address += "?" + query.Encode()
	}
	within := 30 * time.Second
	if last := w.lastWithin(); last > 0 {
		within = last + 5*time.Second
	}
	asking, cancel := context.WithTimeout(ctx, within)
	defer cancel()
	request, err := http.NewRequestWithContext(asking, http.MethodGet, address, nil)
	if err != nil {
		return poolStatus{}, nil, "proxy-down"
	}
	response, err := w.client.Do(request)
	if err != nil {
		return poolStatus{}, nil, "proxy-down"
	}
	defer response.Body.Close()
	text, _ := io.ReadAll(response.Body)
	if response.StatusCode == http.StatusNotFound {
		return poolStatus{}, nil, "plugin-off"
	}
	if response.StatusCode != http.StatusOK {
		return poolStatus{}, nil, "proxy-down"
	}
	var status poolStatus
	if err := json.Unmarshal(text, &status); err != nil {
		return poolStatus{}, nil, "unreadable"
	}
	return status, json.RawMessage(text), ""
}

func (w *watchedPool) lastWithin() time.Duration {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.status.AnswersWithinMs == nil {
		return 0
	}
	return time.Duration(*w.status.AnswersWithinMs) * time.Millisecond
}

func (w *watchedPool) showProblem(problem string) {
	w.mu.Lock()
	was := ""
	if w.view.Problem != nil {
		was = *w.view.Problem
	}
	if was == problem {
		w.mu.Unlock()
		return
	}
	if problem == "" {
		w.view.Problem = nil
	} else {
		w.view.Problem = &problem
	}
	change := w.status.Change
	w.mu.Unlock()
	w.told(change)
}

// show keeps a new status with the blocks it last read, then the blocks of
// the status's blocks change.
func (w *watchedPool) show(ctx context.Context, status poolStatus, raw json.RawMessage) {
	w.mu.Lock()
	blocks := map[string][]poolBlock{}
	if w.view.Reading != nil {
		blocks = w.view.Reading.Blocks
	}
	w.view.Reading = &poolReading{Status: raw, Blocks: blocks}
	w.status = status
	isShown := w.blocked != nil && status.BlocksChange != nil && *w.blocked == *status.BlocksChange
	w.mu.Unlock()
	w.told(status.Change)
	if isShown {
		return
	}
	read, ok := w.sharedBlocks(ctx, status.BlocksChange, status.ReadsBlocks || status.BlocksChange == nil)
	if !ok {
		return
	}
	w.mu.Lock()
	if w.view.Reading != nil {
		w.view.Reading = &poolReading{Status: w.view.Reading.Status, Blocks: read}
	}
	w.blocked = status.BlocksChange
	change := w.status.Change
	w.mu.Unlock()
	w.told(change)
}

// sharedBlocks is the proxy's blocks as of the blocks change: the reading
// blocks.json holds from before a restart, or, when the pool named this
// computer's reader, a fresh one with the management key, kept there.
func (w *watchedPool) sharedBlocks(ctx context.Context, change *int64, isReader bool) (map[string][]poolBlock, bool) {
	path := filepath.Join(w.data, "blocks.json")
	var shared struct {
		Change *int64                 `json:"change"`
		Blocks map[string][]poolBlock `json:"blocks"`
	}
	if text, err := os.ReadFile(path); err == nil && json.Unmarshal(text, &shared) == nil && change != nil && shared.Change != nil && *shared.Change == *change {
		return shared.Blocks, true
	}
	if !isReader {
		return nil, false
	}
	key := w.key()
	if key == "" {
		return nil, false
	}
	response, err := w.manage(ctx, key, http.MethodGet, "/auth-files", nil)
	if err != nil || response.status != http.StatusOK {
		return nil, false
	}
	var listed struct {
		Files []struct {
			AuthIndex string `json:"auth_index"`
			Provider  string `json:"provider"`
			Cooldowns []struct {
				Scope    string `json:"scope"`
				ModelKey string `json:"model_key"`
				Reason   string `json:"reason"`
				RetryAt  string `json:"retry_at"`
			} `json:"cooldowns"`
		} `json:"files"`
	}
	if json.Unmarshal(response.text, &listed) != nil {
		return nil, false
	}
	blocks := map[string][]poolBlock{}
	for _, file := range listed.Files {
		if file.Provider != "claude" || file.AuthIndex == "" || len(file.Cooldowns) == 0 {
			continue
		}
		for _, cooldown := range file.Cooldowns {
			block := poolBlock{Until: cooldown.RetryAt, Reason: cooldown.Reason}
			if cooldown.Scope == "model" {
				block.Model = cooldown.ModelKey
			}
			blocks[file.AuthIndex] = append(blocks[file.AuthIndex], block)
		}
	}
	if encoded, err := json.Marshal(map[string]any{"change": change, "blocks": blocks}); err == nil {
		_ = writeAtomically(path, encoded, 0o600)
	}
	return blocks, true
}

type managed struct {
	status int
	text   []byte
}

// manage sends a request to the pool's management API with key. A refused
// key is emptied, as the proxy bans an address after 5 refusals.
func (w *watchedPool) manage(ctx context.Context, key, method, path string, body any) (managed, error) {
	var reader io.Reader
	if body != nil {
		encoded, _ := json.Marshal(body)
		reader = bytes.NewReader(encoded)
	}
	asking, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	request, err := http.NewRequestWithContext(asking, method, w.address()+"/v0/management"+path, reader)
	if err != nil {
		return managed{}, err
	}
	request.Header.Set("Authorization", "Bearer "+key)
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	response, err := w.client.Do(request)
	if err != nil {
		return managed{}, err
	}
	defer response.Body.Close()
	text, _ := io.ReadAll(response.Body)
	if response.StatusCode == http.StatusUnauthorized {
		_ = writeAtomically(filepath.Join(w.data, keyFile), nil, 0o600)
	}
	return managed{status: response.StatusCode, text: text}, nil
}

// act asks the plugin to retry or reset the account, and fails with the
// cause the Accounts view shows when the pool did nothing.
func (w *watchedPool) act(ctx context.Context, name, action string) error {
	w.mu.Lock()
	index, found, version := "", false, w.status.Version
	for _, account := range w.status.Accounts {
		if account.Name == name {
			index, found = account.AuthIndex, true
		}
	}
	w.mu.Unlock()
	if !found {
		return fmt.Errorf("The proxy holds no account %s.", name)
	}
	key := w.key()
	if key == "" {
		return errors.New("No management key. Enter it in the Install oneclaude tab.")
	}
	response, err := w.manage(ctx, key, http.MethodPost, "/plugins/"+pluginID+"/"+action, map[string]string{"auth_index": index})
	if err != nil {
		return fmt.Errorf("%s did not respond.", w.address())
	}
	switch {
	case response.status < 300:
		return nil
	case response.status == http.StatusUnauthorized:
		return errors.New("401 Unauthorized: the proxy rejected the management key. Enter it in the Install oneclaude tab.")
	case response.status == http.StatusNotFound && len(bytes.TrimSpace(response.text)) == 0:
		if version == "" {
			version = "of another version"
		}
		return fmt.Errorf("404 Not Found: the proxy runs oneclaude %s. Reload this session.", version)
	}
	var answer struct {
		Error string `json:"error"`
	}
	if json.Unmarshal(response.text, &answer) == nil && answer.Error != "" {
		return fmt.Errorf("%d: %s", response.status, answer.Error)
	}
	return fmt.Errorf("%d: %s", response.status, response.text)
}

// usage is the plugin's Usage table for the query, or nil when the pool
// sends none.
func (w *watchedPool) usage(ctx context.Context, period, by, units, project string) json.RawMessage {
	query := url.Values{"period": {period}, "by": {by}, "units": {units}, "project": {project}}
	text := w.resource(ctx, "usage.json?"+query.Encode())
	var table usageTable
	if json.Unmarshal(text, &table) != nil || table.Rows == nil || table.Days == nil {
		return nil
	}
	return text
}

// history is each account's requests by the hour and the log, for the last 7
// days, or nil when the pool sends none.
func (w *watchedPool) history(ctx context.Context) json.RawMessage {
	text := w.resource(ctx, "history.json")
	var read struct {
		Accounts []json.RawMessage `json:"accounts"`
	}
	if json.Unmarshal(text, &read) != nil || read.Accounts == nil {
		return nil
	}
	return text
}

// resource is what the plugin serves at path, or nil when the pool sends none.
func (w *watchedPool) resource(ctx context.Context, path string) json.RawMessage {
	asking, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	request, err := http.NewRequestWithContext(asking, http.MethodGet, w.address()+"/v0/resource/plugins/"+pluginID+"/"+path, nil)
	if err != nil {
		return nil
	}
	response, err := w.client.Do(request)
	if err != nil {
		return nil
	}
	defer response.Body.Close()
	text, err := io.ReadAll(response.Body)
	if err != nil || response.StatusCode != http.StatusOK {
		return nil
	}
	return text
}

// panelPages are the panel's pages a caller opens: oneclaude's dashboard,
// and the OAuth page that signs in an account.
var panelPages = map[string]string{"dashboard": "/plugin-pages/oneclaude/0", "sign-in": "/oauth"}

// panelLink is the page's link through oneclaude's dashboard, which logs the
// panel in with the key after the #, which the browser never sends.
func (w *watchedPool) panelLink(page string) (string, error) {
	path, ok := panelPages[page]
	if !ok {
		return "", fmt.Errorf("The panel has no page %s.", page)
	}
	if key := w.key(); key != "" {
		return w.address() + "/v0/resource/plugins/" + pluginID + "/dashboard#" + url.Values{"key": {key}, "page": {path}}.Encode(), nil
	}
	return w.address() + "/management.html#" + path, nil
}

// openPanel opens the page in this computer's browser.
func (w *watchedPool) openPanel(page string) error {
	address, err := w.panelLink(page)
	if err != nil {
		return err
	}
	opener := ""
	switch {
	case os.Getenv("SSH_CONNECTION") != "":
	case goos == "darwin":
		opener = "open"
	case os.Getenv("DISPLAY")+os.Getenv("WAYLAND_DISPLAY") != "":
		opener = "xdg-open"
	}
	if opener == "" || exec.Command(opener, address).Run() != nil {
		return errors.New("This computer has no browser to open the panel in.")
	}
	return nil
}

type usageTokens struct {
	Input      float64 `json:"input"`
	Output     float64 `json:"output"`
	CacheWrite float64 `json:"cache_write"`
	CacheRead  float64 `json:"cache_read"`
}

func (t usageTokens) total() float64 { return t.Input + t.Output + t.CacheWrite + t.CacheRead }

type usageRow struct {
	Label  string      `json:"label"`
	Tokens usageTokens `json:"tokens"`
	Cost   usageTokens `json:"cost"`
}

type usageTable struct {
	Rows []usageRow       `json:"rows"`
	Days []map[string]any `json:"days"`
}

// optimizePrompt asks Claude, in the person's session, to make the last 30
// days cost less, with the numbers by agent type, project and model.
func (w *watchedPool) optimizePrompt(ctx context.Context) (string, error) {
	tables := map[string]usageTable{}
	for _, by := range []string{"agent", "project", "model"} {
		raw := w.usage(ctx, "month", by, "cost", "")
		var table usageTable
		if raw == nil || json.Unmarshal(raw, &table) != nil {
			return "", errors.New("oneclaude could not read the usage")
		}
		tables[by] = table
	}
	lines := func(table usageTable) []string {
		var listed []string
		for _, row := range table.Rows {
			if len(listed) == 12 || row.Cost.total() <= 0 {
				continue
			}
			cached := ""
			if input := row.Tokens.Input + row.Tokens.CacheWrite + row.Tokens.CacheRead; input > 0 {
				cached = fmt.Sprintf(", %d%% from cache", int(math.Round(row.Tokens.CacheRead/input*100)))
			}
			listed = append(listed, fmt.Sprintf("- %s: %s (cache writes %s, cache reads %s, output %s, input %s), %s tokens%s", row.Label, money(row.Cost.total()), money(row.Cost.CacheWrite), money(row.Cost.CacheRead), money(row.Cost.Output), money(row.Cost.Input), tokenCount(row.Tokens.total()), cached))
		}
		return listed
	}
	text := []string{"Optimize my Claude usage: find where it can cost less without losing quality. These are oneclaude's numbers for the last 30 days, at API list prices.", "", `By agent type ("Main sessions" are the sessions I talk to):`}
	text = append(text, lines(tables["agent"])...)
	text = append(text, "", "By project:")
	text = append(text, lines(tables["project"])...)
	text = append(text, "", "By model:")
	text = append(text, lines(tables["model"])...)
	text = append(text, "", fmt.Sprintf("Any period and breakdown: %s/v0/resource/plugins/%s/usage.json?period=month&by=agent (period quarter, month, week, yesterday or today; by account, model, agent, project, worktree or time).", w.address(), pluginID), "", "Read the agent definitions, Skills and settings behind the most expensive rows, find what drives their cache writes and their output, and propose changes ranked by what each would save per day. Change nothing until I approve.")
	return strings.Join(text, "\n"), nil
}

// money writes dollars as the Accounts view does: $0, $0.42, $1,234.
func money(dollars float64) string {
	switch {
	case dollars < 0.005:
		return "$0"
	case dollars < 1:
		return fmt.Sprintf("$%.2f", dollars)
	}
	whole := fmt.Sprint(int64(math.Round(dollars)))
	for at := len(whole) - 3; at > 0; at -= 3 {
		whole = whole[:at] + "," + whole[at:]
	}
	return "$" + whole
}

// tokenCount writes a count in 3 figures: 1.4M, 32.7M, 832M, 1.05B.
func tokenCount(count float64) string {
	for _, unit := range []struct {
		size   float64
		suffix string
	}{{1e12, "T"}, {1e9, "B"}, {1e6, "M"}, {1e3, "K"}} {
		if count >= unit.size {
			return threeFigures(count/unit.size) + unit.suffix
		}
	}
	return threeFigures(count)
}

func threeFigures(value float64) string {
	if value == 0 {
		return "0"
	}
	digits := 3 - int(math.Floor(math.Log10(math.Abs(value)))) - 1
	if digits < 0 {
		digits = 0
	}
	scale := math.Pow(10, float64(digits))
	rounded := math.Round(value*scale) / scale
	text := fmt.Sprintf("%.*f", digits, rounded)
	if strings.Contains(text, ".") {
		text = strings.TrimRight(strings.TrimRight(text, "0"), ".")
	}
	return text
}
