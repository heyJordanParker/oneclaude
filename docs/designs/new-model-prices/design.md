# Every Claude model counts at a price, also one newer than oneclaude

## Request
> how the f*ck are we over pace when our last week clearly has LOWER total daily usage?

The daily chart shows less than the User spent. The price list gets the missing models.

> okay, update our CLI proxy & sort this out; we need toh ave accurate data.

The costs and the pace become right on devbox, also for the days already logged. The proxy moves to its newest release, after this repository's tests pass on that release.

## Related requests
> put a task on the board & schedule a check every 4 hours for the new proxy version & update it as soon as releases normal opus 5.6 support

That check covered the proxy only. It moved devbox to 8.1.36 and ended.

## Problem
Jordan reads the usage chart and the pace to decide how many agents to run. On 12-25 the chart showed $2,597 for 24 billion tokens, while most of those tokens counted as $0.

### Cause
1. Over 7 days, Opus 5.6 holds 24.8 billion tokens and Sonnet 5.6 holds 21.3 billion, both at $0. `prices.go` lists neither, and `CostOf` answers $0 for a model it doesn't list.
2. That was written on purpose, in a test and in `docs/usage.md`: "A model with no list price adds its tokens and no dollars."

**Root cause:** oneclaude counts a model it has no price for as free, while people use a new model on the day it comes out and get its price only with a later version.
**Also causes:** Fable 5.2 also counted as $0. Nothing else, searched in this project's designs and on the Board.
**Proof:** the tests for the three models and for a model the list lacks fail on the old code with a cost of 0, and pass with the change.
**Decided by:** oneclaude's orchestrator

## Why
A person starts and stops agents by the pace. A pace that leaves out half the work tells them to start more.

## Goal
none

## Current state
Three models Claude Code runs cost $0, and so will each next one until oneclaude is updated.

## Solution
The list gets Opus 5.6, Sonnet 5.6, Fable 5.2, and Mythos 5.2, from Anthropic's price page. A model the list lacks costs what its family's newest listed model does. A model of no known family costs what the newest Opus does.

Refused: a price list downloaded while oneclaude runs. Anthropic publishes its prices as a page for people, and a changed page would break the numbers.

## User's perspective
The daily chart, the usage by model, and the pace count every request. The day a new model comes out, its cost is close, and the next version makes it exact.

## UX
none. The same numbers show in the same places.

## Architecture
```
request log line (model, tokens)
└── model.CostOf
    ├── listed        its own price
    └── not listed    its family's newest price    <- was $0
        ├── usage by day, model, project
        └── pace: the last 15 minutes, and each account's quota per dollar
```
The log keeps tokens and no dollars. The plugin prices the whole log each time it loads, so past days become right when the new version loads.

1. It takes nothing from a second system.
2. The Module's Precedent is unchanged.
3. The work needs one fact, a model's price. It is stored once, in `prices.go`.
4. Today's Architecture supports that.
5. No call is added.

## The proxy plugin, `cli/internal/model`
### Capabilities
- A person can see what their requests cost at API prices.

No line changes.
### Precedent
none changed
### API
No change.
### Depends on
none

## Related work
Decisions: none
Designs: none
Other projects: none

## Overlaps
none

## Verification
1. `go test ./internal/model` in `cli`: the new models cost their list price, and a model the list lacks costs its family's newest.
2. `make -C cli -j2 check` passes, and the same check passes on GitHub against the newest proxy release.

## Done when
- No model that used tokens shows $0 in devbox's usage by model.
- The pace on devbox counts Opus 5.6 and Sonnet 5.6.

## Revisions
1. The first.
