# A person sees each account's agents stay still while the same agents work

## Request
> the agents column is now showing me 2 of 3 values, then flashes the 3rd value for a moment; it's absurd
> <cite>Jordan, 2026-12-27, on Usage in the web app</cite>

- "the agents column": each account's `agents` in `oneclaude/Pool`'s `status()`, which Usage draws. This design changes how the plugin counts them.
- "flashes the 3rd value": a model family that comes and goes in under two seconds while the same agents work.

## Related requests
> we are hitting some INSANE agent numbers (200) what is going on & why are we that high?
> <cite>Jordan, 2026-12-26, on the usage page</cite>

That request made an agent count only while its turn runs, as [finished-agents](../finished-agents/design.md) says. This design keeps that.

## Problem
Jordan reads which agents run on each account, and one family flashes about once a second. The web app's orchestrator read `/api/usage` four times a second for 9 seconds: one account's `{"haiku": 1}` came and went 11 times, each time for 0.25 to 2 seconds. The same count decides where a subagent goes, so an account in the middle of an Opus turn can read as idle.

## Why
Jordan sees how busy each account is at a glance, and subagents go to accounts that have room.

## Goal
none

## Current state
Every request under an agent's session and agent id takes that agent's place, its family, and the end of its turn.

## Root cause
1. A haiku agent flashes. On devbox, Jordan's own session in `dotfiles` sent 31,921 haiku requests and 572 Opus requests in 12 hours, all under one session id and no agent id. Three other sessions sent 2,211 to 15,314 haiku requests each.
2. Those haiku requests are totalrecall's summaries. Its mod asks `model.complete` with `haiku` up to four times a second, and Claude Code sends each question with the session's own id.
3. `Agents` in `cli/internal/session/session.go` keeps one entry per session and agent id. Each request starts that entry's turn with its own family, and each response that ends ends it.
4. So a question takes its agent's place: the Opus agent shows as haiku while the question runs, and as nothing once it ends, though the Opus turn still runs.

**Root cause:** oneclaude takes every request under an agent's ids for that agent's turn. A request that offers no tools is one question outside the conversation, and no agent's turn.
**Also causes:** an Opus agent drops out of the count mid-turn, so its account shows room it lacks, and the subagent limit counts it wrong.
**Proof:** a test sends an Opus request that ends in `tool_use`, then a haiku request of the same session that ends in `end_turn`. The account's agents read `{opus: 1}`, then `{haiku: 1}`, then nothing.
**Decided by:** oneclaude's orchestrator

## Solution
A request that offers no tools is a question. It goes to the account its agent works on, and it neither starts, changes, nor ends that agent's turn. It never counts as an agent, and the subagent limit never refuses it.

## Ways
| What he wants, and what Users have | CURRENT | Questions are not turns | Keep a finished agent a few seconds | One entry per family |
| --- | --- | --- | --- | --- |
| The column stays still while the same agents work | no | yes | no | no |
| The Opus agent counts through its whole turn | no | yes | no | yes |
| A finished agent takes no place | yes | yes | no | yes |
| A question stays on its agent's account and cache | yes | yes | yes | yes |

The test in the Root cause shows each no of CURRENT. Keeping a finished agent still shows the haiku entry, which now lingers, and keeps the Opus agent as haiku. One entry per family keeps the Opus agent, and still flashes the haiku entry with each question.

Claude Code's contract for a mod's call says a question has no tools: "Without `from`, no tools or history but its own". Every turn of an agent offers its tools.

## User's perspective
Jordan's session shows one Opus agent from the start of its turn to its end, and no haiku agent beside it. A program that runs its own haiku agent, such as `claude -p --model haiku`, still shows while that agent runs. Nothing is given up.

## UX
Jordan opens Usage while his session works and totalrecall summarizes it. The account reads one Opus agent the whole turn, and idle after it. No control, word, or place changes, and `UX.md` stays as it is.

## Architecture
```mermaid
flowchart LR
  request["request"] -->|"offers tools: starts the turn"| agents["Agents"]
  request -->|"+ offers none: a question, takes the bound account"| route["the choice of account"]
  response["response: stop_reason"] -->|"ends the turn, + only a turn's"| agents
  agents --> page["each account's agents"]
  agents --> limit["the subagent limit"]
```
The fault: the plugin told a turn from a question by nothing. `interceptBefore` already parses the body's `tools` for the cache prefixes, and marks a request without any a question. A question reads `Bound` for its account, and skips `Start`, `Touch`, `Finish`, and the subagent limit. No check refuses an Agent anything.

1. Anthropic's Messages API runs an agent by its tools: each turn offers them, and the client runs what Claude asks for. A request without tools asks for nothing, so it is one answer.
2. The plugin's Precedents still hold.
3. One fact is needed, whether a request is a turn. The request states it, and `interceptBefore` reads it once.
4. Nothing is worked around: Claude Code and cmod send the question as their contract says.
5. No call is added or changed.

No data or file is added. Decision 0003 gains one sentence at the end of its first paragraph: "A request that offers no tools is a question, and takes no place."
### Breadboard
none

## The proxy plugin, `cli/internal/runtime` and `cli/internal/session`
### Capabilities
No line changes. These hold again:
- A person can see which agents run on each account.
- A person can see how many agents each account has room for.
- An agent can run as many subagents as the accounts take.

Every other line stays as [Capabilities.md](../../../Capabilities.md) holds it.
### Precedent
none changed
### API
`oneclaude/Pool` in `types/index.d.ts`, unchanged:
```text
status()                                  each account's agents hold only turns that run
usage({ period, by, units, project })
history()
retry({ account })
reset({ account })
panelLink({ page })
openPanel({ page })
optimizePrompt()
Change
```
### Depends on
- CLIProxyAPI: gives the plugin each request's body and each event of its response

## Related work
Decisions: [0003](../../architecture/decisions/0003-a-new-subagent-is-refused-at-the-limit.md) gains the sentence above. [0002](../../architecture/decisions/0002-a-conversation-runs-where-its-prompt-is-cached.md) keeps a question on its agent's account.
Designs: [finished-agents](../finished-agents/design.md) ended an agent's place at the end of its turn, and this keeps a question from ending it.
Other projects: cmod-web-ui, cmod-claude-code, and Herdr draw the same `agents`, and change nothing.

## Overlaps
none

## Verification
1. `go test ./internal/runtime -run TestAQuestion` in `cli`: an Opus agent in a turn reads `{opus: 1}` before, during, and after a haiku question of its session, the question goes to the agent's account, and a subagent's question at a full pool is answered.
2. Every older test that sends a body offers a tool in it, as every real turn does, and passes. A request without a body is a turn.
3. `make -C cli -j2 check` passes.

## Done when
- Before the release, check 1 passes. On devbox after it, `/api/usage` read four times a second for a minute changes an account's agents only when an agent starts or ends its turn.

## Revisions
2. Check 2 says how older tests stay turns: their bodies offer a tool, and a request without a body is a turn.
1. The first.
