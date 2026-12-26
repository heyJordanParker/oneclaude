package model

import (
	"regexp"
	"strings"
)

// Tokens are one request's tokens by kind, as Anthropic counts them: each
// token is of one kind.
type Tokens struct {
	Input      int64 `json:"input"`
	Output     int64 `json:"output"`
	CacheRead  int64 `json:"cache_read"`
	CacheWrite int64 `json:"cache_write"`
}

func (t *Tokens) Add(other Tokens) {
	t.Input += other.Input
	t.Output += other.Output
	t.CacheRead += other.CacheRead
	t.CacheWrite += other.CacheWrite
}

// Cost is what tokens cost on the API at list prices, in dollars, by kind.
type Cost struct {
	Input      float64 `json:"input"`
	Output     float64 `json:"output"`
	CacheRead  float64 `json:"cache_read"`
	CacheWrite float64 `json:"cache_write"`
}

func (c *Cost) Add(other Cost) {
	c.Input += other.Input
	c.Output += other.Output
	c.CacheRead += other.CacheRead
	c.CacheWrite += other.CacheWrite
}

// Price is a model's list price in dollars per million tokens. A cache write
// costs the input price times its cache's rate. A model priced by prompt
// length pays Long on every request whose prompt is over LongAbove.
type Price struct {
	Input, Output, CacheRead float64
	LongAbove                int64
	Long                     *Price
}

// Cache is how long a request's cache writes last, which sets their rate:
// Claude Code writes a main session's cache for an hour and a subagent's for
// 5 minutes.
type Cache float64

const (
	FiveMinuteCache Cache = 1.25
	HourCache       Cache = 2
)

// prices are the list prices of Anthropic, from
// platform.claude.com/docs/en/about-claude/pricing, and of OpenAI, from
// developers.openai.com/api/docs/pricing.
var prices = map[string]Price{
	"claude-fable-5-2":  {Input: 8, Output: 40, CacheRead: 0.2},
	"claude-mythos-5-2": {Input: 8, Output: 40, CacheRead: 0.2},
	"claude-fable-5-1":  {Input: 10, Output: 50, CacheRead: 0.25},
	"claude-mythos-5-1": {Input: 10, Output: 50, CacheRead: 0.25},
	"claude-fable-5":    {Input: 10, Output: 50, CacheRead: 1},
	"claude-mythos-5":   {Input: 10, Output: 50, CacheRead: 1},
	"claude-opus-5-6":   {Input: 4, Output: 20, CacheRead: 0.2},
	"claude-opus-5-5":   {Input: 4, Output: 20, CacheRead: 0.2},
	"claude-opus-5":     {Input: 5, Output: 25, CacheRead: 0.5},
	"claude-opus-4-8":   {Input: 5, Output: 25, CacheRead: 0.5},
	"claude-opus-4-7":   {Input: 5, Output: 25, CacheRead: 0.5},
	"claude-opus-4-6":   {Input: 5, Output: 25, CacheRead: 0.5},
	"claude-opus-4-5":   {Input: 5, Output: 25, CacheRead: 0.5},
	"claude-opus-4-1":   {Input: 15, Output: 75, CacheRead: 1.5},
	"claude-opus-4":     {Input: 15, Output: 75, CacheRead: 1.5},
	"claude-sonnet-5-6": {Input: 2, Output: 10, CacheRead: 0.1},
	"claude-sonnet-5-5": {Input: 2, Output: 10, CacheRead: 0.1},
	"claude-sonnet-5":   {Input: 2, Output: 10, CacheRead: 0.2},
	"claude-sonnet-4-6": {Input: 3, Output: 15, CacheRead: 0.3},
	"claude-sonnet-4-5": {Input: 3, Output: 15, CacheRead: 0.3},
	"claude-sonnet-4":   {Input: 3, Output: 15, CacheRead: 0.3},
	"claude-haiku-5-5": {Input: 0.1, Output: 0.5, CacheRead: 0.01,
		LongAbove: 100_000, Long: &Price{Input: 0.5, Output: 2.5, CacheRead: 0.05}},
	"claude-haiku-4-5": {Input: 1, Output: 5, CacheRead: 0.1},
	"claude-3-5-haiku": {Input: 0.8, Output: 4, CacheRead: 0.08},

	"gpt-6.3-astra": gpt(8, 40, 0.4),
	"gpt-6.2-astra": gpt(8, 40, 0.4),
	"gpt-6-astra":   gpt(10, 50, 1),
	"gpt-6.2-sol":   gpt(2, 10, 0.1),
	"gpt-6.1-sol":   gpt(2, 10, 0.1),
	"gpt-6-sol":     gpt(2, 10, 0.2),
	"gpt-6.1-terra": gpt(1, 5, 0.05),
	"gpt-6-luna":    gpt(0.1, 0.5, 0.01),
	"gpt-5.6-sol":   gpt(5, 30, 0.5),
	"gpt-5.6-terra": gpt(2, 12, 0.2),
	"gpt-5.6-luna":  gpt(0.2, 1.2, 0.02),
	"gpt-5.5":       gpt(5, 30, 0.5),
	"gpt-5.4":       gpt(2.5, 15, 0.25),
	"gpt-5.4-mini":  {Input: 0.75, Output: 4.5, CacheRead: 0.075},
	"gpt-5.3-codex": {Input: 1.75, Output: 14, CacheRead: 0.175},
	"gpt-5.2":       {Input: 1.75, Output: 14, CacheRead: 0.175},
	"gpt-5.1":       {Input: 1.25, Output: 10, CacheRead: 0.125},
}

// gpt is the price of a GPT model, which doubles over 272,000 prompt tokens,
// and there costs half as much again for output.
func gpt(input, output, cacheRead float64) Price {
	return Price{Input: input, Output: output, CacheRead: cacheRead,
		LongAbove: 272_000, Long: &Price{Input: 2 * input, Output: 1.5 * output, CacheRead: 2 * cacheRead}}
}

// newestGPT is the newest GPT model in prices of each tier OpenAI names.
var newestGPT = map[string]string{
	"astra": "gpt-6.3-astra",
	"sol":   "gpt-6.2-sol",
	"terra": "gpt-6.1-terra",
	"luna":  "gpt-6-luna",
}

func isGPT(modelID string) bool {
	return strings.HasPrefix(Canonical(modelID), "gpt-")
}

// newest is each family's newest model in prices. It prices a request logged
// before the log recorded its model, and a model prices doesn't list yet.
var newest = map[Family]string{
	Opus:   "claude-opus-5-6",
	Sonnet: "claude-sonnet-5-6",
	Haiku:  "claude-haiku-5-5",
	Fable:  "claude-fable-5-2",
}

var dated = regexp.MustCompile(`-\d{8}$`)

// Canonical is a model id as the price table names it: lowercase, without a
// date or a context-window suffix such as [1m].
func Canonical(modelID string) string {
	id := strings.ToLower(strings.TrimSpace(modelID))
	if cut, _, found := strings.Cut(id, "["); found {
		id = cut
	}
	return dated.ReplaceAllString(id, "")
}

// Label names a model as its maker does: claude-opus-5-5 is Opus 5.5,
// claude-3-5-haiku is Haiku 3.5, and gpt-6.1-terra is GPT-6.1 Terra.
func Label(modelID string) string {
	if version, isGPT := strings.CutPrefix(modelID, "gpt-"); isGPT {
		words := strings.Split(version, "-")
		for i, word := range words[1:] {
			words[i+1] = strings.ToUpper(word[:min(1, len(word))]) + word[min(1, len(word)):]
		}
		return "GPT-" + strings.Join(words, " ")
	}
	var words, version []string
	for _, part := range strings.Split(strings.TrimPrefix(modelID, "claude-"), "-") {
		if part == "" {
			continue
		}
		if part[0] >= '0' && part[0] <= '9' {
			version = append(version, part)
		} else {
			words = append(words, strings.ToUpper(part[:1])+part[1:])
		}
	}
	return strings.TrimSpace(strings.Join(words, " ") + " " + strings.Join(version, "."))
}

// ModelOf is the model a request is counted under: its own, or its family's
// newest for a request logged without one.
func ModelOf(modelID string, family Family) string {
	if id := Canonical(modelID); id != "" {
		return id
	}
	return newest[family]
}

// CostOf prices one request's tokens, its cache writes at the rate of the
// cache they go to. A model prices doesn't list yet costs what its family's
// newest does, and one of no known family what the newest Opus does. A GPT
// model costs what its tier's newest does, and one of no known tier what the
// newest Sol does.
func CostOf(modelID string, t Tokens, cache Cache) Cost {
	p, ok := prices[Canonical(modelID)]
	switch {
	case isGPT(modelID):
		// OpenAI keeps its cache for 30 minutes, at the rate Anthropic takes
		// for 5.
		cache = FiveMinuteCache
		if !ok {
			tier := modelID[strings.LastIndex(modelID, "-")+1:]
			if _, known := newestGPT[tier]; !known {
				tier = "sol"
			}
			p = prices[newestGPT[tier]]
		}
	case !ok:
		family := FamilyOf(modelID)
		if family == "" {
			family = Opus
		}
		p = prices[newest[family]]
	}
	if p.Long != nil && t.Input+t.CacheRead+t.CacheWrite > p.LongAbove {
		p = *p.Long
	}
	const perMillion = 1e-6
	return Cost{
		Input:      float64(t.Input) * p.Input * perMillion,
		Output:     float64(t.Output) * p.Output * perMillion,
		CacheRead:  float64(t.CacheRead) * p.CacheRead * perMillion,
		CacheWrite: float64(t.CacheWrite) * p.Input * float64(cache) * perMillion,
	}
}
