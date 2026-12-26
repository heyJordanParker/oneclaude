package model

import (
	"math"
	"testing"
)

func near(a, b float64) bool { return math.Abs(a-b) < 1e-9 }

func TestARequestCostsWhatClaudeCodeSaysItCosts(t *testing.T) {
	cost := CostOf("claude-opus-5-5", Tokens{Input: 2, Output: 127, CacheWrite: 43544}, HourCache)
	if !near(cost.Input+cost.Output+cost.CacheRead+cost.CacheWrite, 0.3509) {
		t.Fatalf("cost = %+v, want $0.3509", cost)
	}
}

func TestACacheWriteForFiveMinutesCostsLessThanOneForAnHour(t *testing.T) {
	tokens := Tokens{CacheWrite: 1_000_000}
	if minutes, hour := CostOf("claude-opus-5-5", tokens, FiveMinuteCache), CostOf("claude-opus-5-5", tokens, HourCache); !near(minutes.CacheWrite, 5) || !near(hour.CacheWrite, 8) {
		t.Fatalf("a million Opus 5.5 cache-write tokens cost %v for 5 minutes and %v for an hour, want $5 and $8", minutes.CacheWrite, hour.CacheWrite)
	}
}

func TestAModelIsPricedWithoutItsDateOrContextSuffix(t *testing.T) {
	for _, id := range []string{"claude-haiku-4-5-20251001", "Claude-Haiku-4-5[1m]"} {
		if got := Canonical(id); got != "claude-haiku-4-5" {
			t.Errorf("Canonical(%q) = %q", id, got)
		}
	}
	if Canonical("claude-opus-5-5") == Canonical("claude-opus-5") {
		t.Fatal("Opus 5.5 and Opus 5 are priced apart")
	}
}

func TestHaikuPaysTheLongPriceOverAHundredThousandPromptTokens(t *testing.T) {
	short := CostOf("claude-haiku-5-5", Tokens{Input: 60_000, CacheRead: 40_000}, HourCache)
	long := CostOf("claude-haiku-5-5", Tokens{Input: 60_000, CacheRead: 40_001}, HourCache)
	if !near(short.Input, 0.006) || !near(long.Input, 0.03) {
		t.Fatalf("a 100,000-token prompt paid %v for input and one token more %v, want $0.006 and $0.03", short.Input, long.Input)
	}
}

func TestTheModelsClaudeCodeRunsCostTheirListPrice(t *testing.T) {
	million := Tokens{Input: 1_000_000, Output: 1_000_000, CacheRead: 1_000_000, CacheWrite: 1_000_000}
	for id, want := range map[string]Cost{
		"claude-opus-5-6":   {Input: 4, Output: 20, CacheRead: 0.2, CacheWrite: 8},
		"claude-sonnet-5-6": {Input: 2, Output: 10, CacheRead: 0.1, CacheWrite: 4},
		"claude-fable-5-2":  {Input: 8, Output: 40, CacheRead: 0.2, CacheWrite: 16},
	} {
		got := CostOf(id, million, HourCache)
		if !near(got.Input, want.Input) || !near(got.Output, want.Output) || !near(got.CacheRead, want.CacheRead) || !near(got.CacheWrite, want.CacheWrite) {
			t.Errorf("a million %s tokens of each kind cost %+v, want %+v", id, got, want)
		}
	}
}

func TestAModelThePriceListLacksCostsWhatItsFamilysNewestDoes(t *testing.T) {
	for id, want := range map[string]float64{
		"claude-opus-9":     4,
		"claude-sonnet-9-1": 2,
		"claude-haiku-9":    0.5,
		"claude-fable-9":    8,
		"claude-newname-1":  4,
	} {
		if got := CostOf(id, Tokens{Input: 1_000_000}, HourCache); !near(got.Input, want) {
			t.Errorf("a million %s input tokens cost %v, want %v", id, got.Input, want)
		}
	}
}

func TestARequestLoggedWithoutItsModelCountsAsItsFamilysNewest(t *testing.T) {
	if got := ModelOf("", Opus); got != "claude-opus-5-6" {
		t.Fatalf("ModelOf = %q", got)
	}
	if got := ModelOf("claude-opus-5-20260101", Opus); got != "claude-opus-5" {
		t.Fatalf("ModelOf = %q", got)
	}
}

func TestAGPTModelCostsOpenAIsListPrice(t *testing.T) {
	short, long := Tokens{Input: 100_000, Output: 100_000, CacheRead: 100_000, CacheWrite: 72_000}, Tokens{Input: 100_001, Output: 100_000, CacheRead: 100_000, CacheWrite: 72_000}
	for id, want := range map[string][2]Cost{
		"gpt-6.1-terra": {{Input: 0.1, Output: 0.5, CacheRead: 0.005, CacheWrite: 0.09}, {Input: 0.200002, Output: 0.75, CacheRead: 0.01, CacheWrite: 0.18}},
		"gpt-6-luna":    {{Input: 0.01, Output: 0.05, CacheRead: 0.001, CacheWrite: 0.009}, {Input: 0.0200002, Output: 0.075, CacheRead: 0.002, CacheWrite: 0.018}},
		"gpt-7-terra":   {{Input: 0.1, Output: 0.5, CacheRead: 0.005, CacheWrite: 0.09}, {Input: 0.200002, Output: 0.75, CacheRead: 0.01, CacheWrite: 0.18}},
		"gpt-7":         {{Input: 0.2, Output: 1, CacheRead: 0.01, CacheWrite: 0.18}, {Input: 0.400004, Output: 1.5, CacheRead: 0.02, CacheWrite: 0.36}},
	} {
		for i, tokens := range []Tokens{short, long} {
			got := CostOf(id, tokens, HourCache)
			if !near(got.Input, want[i].Input) || !near(got.Output, want[i].Output) || !near(got.CacheRead, want[i].CacheRead) || !near(got.CacheWrite, want[i].CacheWrite) {
				t.Errorf("%s: %+v cost %+v, want %+v", id, tokens, got, want[i])
			}
		}
	}
}

func TestAModelIsNamedAsItsMakerNamesIt(t *testing.T) {
	for id, want := range map[string]string{
		"claude-opus-5-6":  "Opus 5.6",
		"claude-3-5-haiku": "Haiku 3.5",
		"gpt-6.1-terra":    "GPT-6.1 Terra",
		"gpt-5.5":          "GPT-5.5",
	} {
		if got := Label(id); got != want {
			t.Errorf("Label(%q) = %q, want %q", id, got, want)
		}
	}
}
