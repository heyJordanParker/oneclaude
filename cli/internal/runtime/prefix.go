package runtime

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"slices"
	"sync"
	"time"
)

// A prompt is the blocks Anthropic caches in order: the tools, the system
// prompt, then each message's blocks. prefixesOf fingerprints the prompt up
// to each message block, so two requests whose messages start alike share
// those fingerprints, whatever their session. Only message blocks count,
// because every Claude Code session shares its tools and system prompt, and
// placing on those alone would pile every new conversation onto one account.
// marked are the fingerprints at the blocks Claude Code asks Anthropic to
// cache, where an account holds the prompt once it answered.
func prefixesOf(body []byte) (all, marked []string) {
	var prompt struct {
		Tools    []json.RawMessage `json:"tools"`
		System   json.RawMessage   `json:"system"`
		Messages []struct {
			Role    string          `json:"role"`
			Content json.RawMessage `json:"content"`
		} `json:"messages"`
	}
	if json.Unmarshal(body, &prompt) != nil || len(prompt.Messages) == 0 {
		return nil, nil
	}
	sum := sha256.New()
	for _, tool := range prompt.Tools {
		sum.Write(uncached(tool))
	}
	for _, block := range blocksOf(prompt.System) {
		sum.Write(uncached(block))
	}
	for _, message := range prompt.Messages {
		for _, block := range blocksOf(message.Content) {
			sum.Write([]byte(message.Role))
			sum.Write(uncached(block))
			fp := hex.EncodeToString(sum.Sum(nil))
			all = append(all, fp)
			if isMarked(block) {
				marked = append(marked, fp)
			}
		}
	}
	return all, marked
}

// blocksOf reads a system prompt or a message's content, which is either a
// list of blocks or one string.
func blocksOf(raw json.RawMessage) []json.RawMessage {
	var blocks []json.RawMessage
	if json.Unmarshal(raw, &blocks) == nil {
		return blocks
	}
	if len(raw) == 0 {
		return nil
	}
	return []json.RawMessage{raw}
}

// uncached is a block without its cache_control, which Claude Code moves to
// the newest block on each turn while the text stays the same. It cuts the
// field out of the block's own bytes, so a block reads the same with or
// without it.
func uncached(block json.RawMessage) []byte {
	if !bytes.Contains(block, cacheControl) {
		return block
	}
	dec := json.NewDecoder(bytes.NewReader(block))
	if open, err := dec.Token(); err != nil || open != json.Delim('{') {
		return block
	}
	opened := dec.InputOffset()
	start := opened
	for dec.More() {
		key, err := dec.Token()
		if err != nil {
			return block
		}
		var value json.RawMessage
		if dec.Decode(&value) != nil {
			return block
		}
		end := dec.InputOffset()
		if key == "cache_control" {
			rest := block[end:]
			if start == opened {
				rest = bytes.TrimLeft(bytes.TrimLeft(bytes.TrimLeft(rest, " \t\r\n"), ","), " \t\r\n")
			}
			return append(slices.Clone(block[:start]), rest...)
		}
		start = end
	}
	return block
}

var cacheControl = []byte(`"cache_control"`)

func isMarked(block json.RawMessage) bool {
	return bytes.Contains(block, cacheControl) && !bytes.Equal(uncached(block), block)
}

// Caches remembers which account holds each prompt and each cache key's
// group, so a new conversation that shares one goes to the account that
// cached it.
type Caches struct {
	mu     sync.Mutex
	places map[string]place
}

type place struct {
	account string
	at      time.Time
}

func NewCaches() *Caches {
	return &Caches{places: map[string]place{}}
}

// Hold records that account holds each fingerprint as of now.
func (c *Caches) Hold(account string, now time.Time, fps ...string) {
	if account == "" {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, fp := range fps {
		c.places[fp] = place{account: account, at: now}
	}
}

// Holder is the account that cached the longest of fps within ttl.
func (c *Caches) Holder(fps []string, now time.Time, ttl time.Duration) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	for i := len(fps) - 1; i >= 0; i-- {
		if p, ok := c.places[fps[i]]; ok && now.Sub(p.at) <= ttl {
			return p.account
		}
	}
	return ""
}

// cachesKept is how many places Caches keeps before it drops the old ones.
const cachesKept = 20000

// Forget drops every place older than ttl once it holds more than kept.
func (c *Caches) Forget(now time.Time, ttl time.Duration, kept int) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.places) <= kept {
		return
	}
	for fp, p := range c.places {
		if now.Sub(p.at) > ttl {
			delete(c.places, fp)
		}
	}
}
