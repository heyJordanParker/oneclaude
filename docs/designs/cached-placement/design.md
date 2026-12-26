# A conversation reads its prompt from the account that already cached it

## Request
Jordan, 2026-12-12, on the proposal "oneclaude places each request on the account that already has its prompt cached":

> okay, build it & notify totalrecall after
>
> (finish eveyrhting; don't ask me to babysit pushing, releases, commits, etc; that's not necessary now)

That proposal named three cases oneclaude got wrong. Version 0.13.0 fixed the first two, forks and mods that share a prompt. This design builds the third: "A session that changes its prompt. The session keeps its account even though the cached prompt no longer matches."

## Related requests
Jordan, 2026-12-12, on the same proposal:

> This does sound handy.
>
> removing that is unclear though - what did we use it for? are we removing a capability?
>
> also what about total # of parallel sessions?

The cache key stays, and an account at its agent limit still takes no conversation that moves.

Jordan, 2026-12-12:

> I expect a fucking proposal, FORM FIRST PRINCIPLES, and based on a SYSTEM precedent of what API & extension points we provide so totalrecall AND OTHER MODS can have the needed capabilities here

No mod has to send anything new for this.

## Problem
An agent with totalrecall answers in several sessions, its branches, which all start with the same view of one chat. When the branches run on two accounts, each account writes that view into its own cache.

On 2026-12-25 Jarvis had 18 sessions. Two of them left their shared account at 13:19 local time, when a connection to Anthropic was reset. One went to a second account and one to a third. The other branches later joined the second. The branch on the third stayed there for 750 requests, until 02:01, so a new view of the chat was written on both accounts.

The request log of that day has 135 turns that began within an hour of the session's last request, on another account than the turn before them on the same model. They wrote 54,397 tokens each on average. The 284 turns that began on the same account wrote 36,741. The project manager's 12 sessions stayed on one account all day, and none of their turns did this.

### Cause
1. The two sessions moved because their connection failed. The log has both failures on the first account, at 13:19:18 and 13:19:19, and both retries, which wrote 193,034 and 115,950 tokens on two other accounts.
2. The branch never came back, because `pick` keeps a conversation on its account until it was idle for an hour, whatever that account has cached of the prompt.
3. With totalrecall, a new turn drops the steps of the last one. So the session's own part of the cache is worth nothing at a turn's start, and only the shared view counts.

**Root cause:** the decision that a conversation keeps its account until its cache expired. It takes a conversation's cache to be its own and to last an hour. A prompt that changes, or that sessions share, breaks both. The approved proposal placed each request, and version 0.13.0 placed only new conversations.
**Also causes:** nothing else found, in the Board's threads or this project's designs.
**Proof:** the log lines above. A test sends the same requests with the change and without it. Without it, the strayed session stays away from the new view. With it, the session goes to the account that cached it.
**Decided by:** oneclaude's orchestrator

## Why
Cache writes are the dearest input, so the same work leaves more of each account's week.

## Goal
none

## Current state
A fork, or a new session with a cache key, starts on the account that cached its prompt. Once started, it stays there until it was idle for an hour.

## Solution
oneclaude places each request on the account that cached the longest start of its prompt, while that account has room. A conversation stays where it is when its own account cached as much.

## User's perspective
A person's accounts last longer, and nothing they see changes. An agent in the middle of a turn stays on its account, because only that account cached the turn's last step.

## UX
none

## Architecture
```
a request
├── interceptBefore
│   ├── prefixesOf      fingerprints the prompt at each block   <- the model counts too
│   ├── Caches.Holder   the account with the longest cached start,
│   │                   the conversation's own on a tie           <- one account per start before
│   └── Caches.Holder   the account that holds the cache key
└── pick
    ├── new, or its account is gone:
    │     1. the longest cached start   <- the cache key came first
    │     2. the cache key
    │     3. the shares
    └── on an account: moves to the longest cached start,
          when that account has room    <- never moved before
```
The fault: `Caches` kept one account for each start of a prompt, the last to send it, and only a new conversation asked it. So oneclaude could not tell that another account held more of a running conversation's prompt.

`Caches` alone writes who cached what, in memory. `Agents` alone writes where each conversation runs.

What each request does:
- **The next step of a turn:** the last step is cached on its own account only, so it stays.
- **A new turn, and its account has the view:** a tie, so it stays.
- **A new turn, and only another account has the view:** it moves, and reads the view there. It had nothing of its own left to lose.
- **A new turn, and no account has the view:** it stays, and writes the view once. The other branches then follow it at their next turns.
- **A side request with a prompt of its own, such as a title:** no account cached it, so nothing moves.
- **The other account is at its agent limit, spent, or signed out:** it stays.

Anthropic keeps a cache for each model, so the model becomes part of the fingerprint. Jarvis's branches ran on Opus 5.5 and Opus 5.6 that day, and without this a session would move to an account that cached its prompt for the other model.

Time: each request is fingerprinted today, and that work stays the same. The lookup adds a few map reads.

1. It copies one system, cache-aware routing in the Kubernetes Gateway API Inference Extension: the longest cached prefix picks the server, and a full server is passed over.
2. That Precedent held for new conversations only, and now holds for every request.
3. The work needs two facts: what each account cached and when, and where each conversation runs. Each is stored once.
4. Today's Architecture supports it once `Caches` keeps every account that cached a start.
5. No call is added. The mods' `x-oneclaude-cache-key` keeps its meaning.

This Decision replaces `0002-a-conversation-keeps-its-account.md`, which held only while a conversation's cache was its own:

> # A conversation runs where most of its prompt is cached, and never changes provider
>
> Each account has its own cache, and a prompt an account has not cached is paid for at full price. So each request goes to the account that cached the longest start of its prompt, while that account has room. A conversation stays on its account on a tie, and until it was idle for an hour when no account cached its prompt. It never moves between Claude and Codex.
>
> Rejected: a conversation that keeps its account whatever its prompt is, because sessions that share a prompt then write it once on each account. Rejected: the best account by quota for each request, because each move sends the whole prompt again.

## The proxy plugin, `cli/internal/runtime`
### Capabilities
The Conversations lines of `Capabilities.md`. No line changes, and the third becomes true for a conversation whose prompt changes.
- A person can work without choosing an account.
- A person can use up each account's week before it resets.
- A person can go on with a conversation from its cache.
- A person can fork a conversation and keep its cache.
- A person can talk to an agent while every account is at its agent limit.
- An agent can run as many subagents as the accounts take.
- An agent can learn when to start a refused subagent again.
- A person can change how many agents an account runs at once.
- A person can keep the agent limits from changing by themselves.
- A person can change how long a refused subagent waits.
- A person can change how long a conversation stays on its account.
- A person can change how often an idle account's usage is read.
- A person can turn the routing off and on.
### Precedent
The Kubernetes Gateway API Inference Extension for the cached prompt, and Envoy's weighted least request balancer for the shares, as today.
### API
What a filter can answer about placement:
- `x-oneclaude-cache-key`: sessions that send one value start on one account, also before any account cached their prompt.

No change. `docs/filters.md` says that a session "stays on its account", and will say when it moves.
### Depends on
- CLIProxyAPI, which asks the plugin for each request's account

## Related work
Decisions: [a conversation keeps its account](../../architecture/decisions/0002-a-conversation-keeps-its-account.md), replaced here. [A new subagent is refused at the limit](../../architecture/decisions/0003-a-new-subagent-is-refused-at-the-limit.md) holds, and a running subagent is never refused.
Designs: none
Other projects: none. totalrecall already sends the key.

## Overlaps
none

## Verification
1. `go test ./internal/runtime` in `cli`: a session in a turn stays, one whose view both accounts cached stays, one whose view only the other account cached moves there, and one whose view was cached there for another model stays.
2. `make -C cli -j2 check` passes, with the `DevProxy` tests, which send requests through a real CLIProxyAPI.
3. The request log on devbox, one working day after the release: the count of warm turns that began on another account than the turn before them on the same model, 135 on 2026-12-25.

## Done when
- A session that begins a turn runs on the account that cached its view, while that account has room: checks 1 and 2.
- The day's count falls to the turns whose account had no room: check 3, after the release.

## Revisions
1. The first.
