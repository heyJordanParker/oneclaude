# A person sees the agents that work, and a finished one takes no place on an account

## Request
> we are hitting some INSANE agent numbers (200) what is going on & why are we that high?
>
> check & propose fixes if so
> <cite>Jordan, 2026-12-26, on the usage page</cite>

- "agent numbers (200)": the count of agents beside the combined usage, `pool.agents` in `status.json`.

> sure figure out & fix this
> <cite>Jordan, 2026-12-26, on the proposal to stop counting finished agents</cite>

- "fix this": the count holds only agents that work, and the limits use the same count.

## Related requests
none

## Problem
Jordan reads how many agents run, and saw about 200. The request log of that hour gives 211 counted at 13:49, of which 41 sent another request in the next 5 minutes. The rest had finished. Most came from trials that start one `claude -p` for each question.

The agent limits use the same count. So oneclaude refused new Opus subagents five times in half an hour while the accounts had room.

### Cause
1. The page said 200 agents. The plugin counts each conversation whose last request is under 5 minutes old.
2. The plugin sees requests, and a window over them was its only sign that an agent works. It never read how a response ends, though Claude says there whether the turn goes on.

**Root cause:** oneclaude takes "seen in the last 5 minutes" for "works". It stands in `model.ActiveWindow` and in `docs/plan.md`.
**Also causes:** refused subagents while accounts have room, and new conversations sent away from the account that holds their cache, because finished agents fill it.
**Proof:** 12 agents that end their turn leave the count at 12 and fill both test accounts. Reading the end of the turn makes it 0, and taking that line out brings 12 back.
**Decided by:** oneclaude's orchestrator

## Why
The number tells a person how busy their accounts are, and subagents start whenever there is room.

## Goal
none

## Current state
A finished agent counts for 5 minutes.

## Solution
An agent works from its request until a response ends its turn. The plugin reads `stop_reason` in each response. `tool_use` and `pause_turn` go on, and every other reason ends the turn.

## Ways
| What he wants, and what Users have | Read the end of the turn | A shorter window | Ask cmod which sessions are open |
| --- | --- | --- | --- |
| The number is the agents that work | yes | no | no |
| A finished agent takes no place | yes | no | no |
| An agent that runs a long command counts | yes | no | yes |
| A conversation keeps its account and its cache | yes | yes | yes |
| Works for agents without cmod | yes | yes | no |

A window of 1 minute drops an agent whose command takes longer, and 2,676 of 119,013 gaps between two requests did. cmod lists no `claude -p` run without a saved session, which the trials are, and an open session can be idle.

## User's perspective
The number falls to the agents that work. A session that waits for its person shows as idle at once. An agent stopped in the middle of a turn still counts for 5 minutes, because nothing tells the proxy.

## UX
Jordan starts 200 short runs, about 17 at once. The page shows those 17 beside his other working agents. No control, word, or place changes, and `UX.md` stays as it is.

## Architecture
```mermaid
flowchart LR
  request["request"] -->|"starts: works"| agents["Agents: account, last request, + finished"]
  response["response: stop_reason"] -->|"+ ends the turn"| agents
  agents --> page["the count on the page"]
  agents --> limit["the limits and the choice of account"]
```
The fault: the count was worked out from time, while the response states the fact.

The plugin already gets each event of each response, for the filters. It now keeps which agent each response is for. `agents.json` saves `finished`, so an update of the plugin brings no finished agent back.

The limits stay at 19. In the last two days accounts served 1,362 Opus requests with 60 or more agents counted, and Anthropic throttled none. A limit still lowers itself when throttles come below it.

1. Inference gateways count the requests a server works on, never those it served lately. An agent's tools belong to its turn, so here the turn is what counts.
2. The Precedents of the plugin still hold.
3. The work needs one fact, whether an agent's turn goes on. Claude states it, and `Agents` stores it once.
4. The proxy gives the plugin every response, so nothing is worked around.
5. No call is added.

Decision 0003 gains: "An agent takes a place from its request until Claude ends its turn, tools included, because a finished one sends Anthropic nothing."

## The proxy plugin, `cli/internal/runtime` and `cli/internal/session`
### Capabilities
No line changes. These become true again:
- An agent can run as many subagents as the accounts take.
- A person can see which agents run on each account.
- A person can see how many agents each account has room for.
### Precedent
none changed
### API
No call changes. `agents` in `status.json` holds the agents that work.
### Depends on
- CLIProxyAPI, which gives the plugin each request and each event of its response

## Related work
Decisions: [0003](../../architecture/decisions/0003-a-new-subagent-is-refused-at-the-limit.md) sets the limit this count is held against. [0002](../../architecture/decisions/0002-a-conversation-runs-where-its-prompt-is-cached.md) keeps a finished conversation on its account.
Designs: none
Other projects: none. cmod-claude-code and Herdr draw the same number.

## Overlaps
none

## Verification
1. `go test ./internal/runtime -run TestAFinishedAgent` in `cli`: 12 agents that end their turn count as 0, 12 that run a tool as 12, the next is refused, and a finished one goes on at its account.
2. `go test . -run TestDevProxyRefuses` in `cli`: the same limit through a real CLIProxyAPI.
3. `make -C cli -j2 check` passes.

## Done when
- The page's count follows the agents that work: on devbox after the release, `status.json` against the agents the log shows going on.
- No subagent is refused while an account has room: check 1, and the plugin's log after the release.

## Revisions
1. The first.
