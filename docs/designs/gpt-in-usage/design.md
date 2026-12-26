# The usage table counts requests to GPT models too

## Request
> okay, update our CLI proxy & sort this out; we need toh ave accurate data.
> <cite>Jordan, 2026-12-26, on his usage</cite>

- "accurate data": the table's rows and totals hold every request the proxy answered. It holds none to a GPT model.

## Related requests
> my codex account is 100% not visible right now (& we should be able to show the same kind of data for it, even if we're not & should not be doing any fancy routing there)
> <cite>Jordan, 2026-10-16, on the accounts screen</cite>

- The Codex account shows the data a Claude account shows, its requests' usage included. Its requests stay unrouted.

> sure but we want a breakdown by worktree too. build it
> <cite>Jordan, 2026-12-26, on the usage by project</cite>

- A GPT request splits by project and by worktree as a Claude request does.

## Problem
Jordan reads the usage table to see what each project used. A program that calls a GPT model through the proxy adds nothing to it. constructor sends pictures to `gpt-6.1-terra` all day, and its builder found its own answered call in no row. The live proxy's log chose a Codex account for a GPT model 20,523 times from 2026-12-24 to 2026-12-26, and the request log holds no GPT line. A retried call can repeat that log line, so the calls can be fewer.

### Cause
1. The proxy tells the plugin of each GPT request, and `observe` in `traffic.go` returns at once for every provider but Claude.
2. The plugin was built to place Claude requests on accounts, and the request log began as a part of that placing. The usage table reads that log, so it holds only what the plugin places.

**Root cause:** the plugin logs the requests it routes, while the usage table promises the requests the proxy answered.
**Also causes:** nothing anybody met.
**Proof:** in a trial test, one `gpt-6.1-terra` request makes no row on today's code. With the Codex provider let through, it makes one, and without it the row is gone again.
**Decided by:** oneclaude's orchestrator

## Why
A person sees the whole use of a project, and what its GPT part would cost on the API beside its Claude part.

## Goal
none

## Current state
The table and the dashboard's requests of 7 days leave out GPT requests and don't say so. `docs/usage.md` says the table adds up every request the proxy answered.

## Solution
The plugin logs each request a Codex account answered, in the same request log, with its model, account, project, and tokens. It prices them at OpenAI's list prices.

## Ways
| What he wants, and what Users have | Log Codex requests in the request log | Read the proxy's own request counts | A table of its own for GPT |
| --- | --- | --- | --- |
| Rows and totals hold every request | yes | yes | no |
| Split by project and worktree | yes | no | yes |
| Dollars at API prices | yes | no | yes |
| Claude accounts' routing, limits, pace, and Log stay | yes | yes | yes |

The proxy counts requests by credential, holds no project, and keeps its queue of answers in memory for an hour at most. A second table leaves each project's total split over two places.

## User's perspective
Each project's row holds its GPT requests, and the split by model has a row for each GPT model. The totals grow by them from the day this ships. Earlier GPT requests stay missing, because nothing recorded their tokens. The dollars are what the same tokens cost on OpenAI's API, as they are for Claude. A ChatGPT subscription is flat-priced, so nobody pays them.

## UX
Jordan opens Usage and splits by project: constructor's row has grown. He splits by model and reads "GPT-6.1 Terra" beside "Opus 5.6".

- By account, a Codex account has a row named "jordan (Codex)", because a Claude account can have the same name. It keeps the row while it is turned off, as a Claude account does. Two credential files of one login share it: Jordan's proxy holds two, from before and after his plan changed.
- "Requests in the last 7 days" counts GPT requests, with those that failed.
- No control changes. The bars, the pace, the combined usage, and the Log stay about the Claude accounts.

None of it is a new place or control. It makes the table hold what it says it holds. `UX.md` stays, since its sections name no model.

## Architecture
```
CLIProxyAPI
└── the plugin
    ├── before a request
    │   ├── to Claude: filters, limits, and placing            as today
+   │   └── to any other model: keeps who sent it, and changes nothing
    └── after an answer
        ├── from a Claude account
        │   ├── the account's state, limits, and Log           as today
        │   └── a line in requests.jsonl                       as today
+       └── from a Codex account
+           └── a line in requests.jsonl
                └── the usage table, and the requests by hour
```
`observe` splits in two: what an answer says of a Claude account, and the line both kinds of answer write. Only the second runs for a Codex account, so a GPT answer can't touch a limit, a block, or the Log.

- **Tokens.** OpenAI's input count includes the tokens read from and written to its cache, and Anthropic's does not. The line holds them apart, so each token counts once.
- **Prices.** `prices.go` gets the GPT models with OpenAI's list prices, from its [pricing page](https://developers.openai.com/api/docs/pricing). A prompt over 272,000 tokens pays the long price, as `Price.Long` does today. A cache write costs 1.25 times the input. A GPT model the list lacks costs what the newest of its tier does: Luna, Terra, Sol, or Astra. One of no known tier costs what the newest Sol does. Today's fallback would price it as Opus.
- **Accounts.** The plugin keeps the name of each Codex credential the proxy lists, also of a disabled one. Today it forgets a disabled one, and its requests would move to "Removed accounts".
- **Names.** `Label` writes `gpt-6.1-terra` as "GPT-6.1 Terra", as OpenAI does.

1. It copies what the plugin does for Claude requests. No second system comes in.
2. The plugin has no Precedent of its own to break.
3. The one fact is the answered request. The request log stores it once, and every count is worked out from it.
4. Today's Architecture mixes the account's state with the log line in one function. The split ends that.
5. No call is added. `usage()` and `history()` answer as they do, with more in them.

## The proxy plugin, `cli/internal/runtime` and `cli/internal/model`
### Capabilities
No line changes. These become true for GPT requests:
- A person can see what their requests cost at API prices.
- A person can see how many tokens their requests used.
- A person can split their usage by account, model, agent type, project, or time.
- A person can see how many requests each hour had, and how many failed.

Every other line stays as [Capabilities.md](../../../Capabilities.md) holds it.
### Precedent
none changed
### API
`oneclaude/Pool` in `types/index.d.ts`:
```diff
  status()
+   codex[].auth_index      the account's row in history()
  usage({ period, by, units, project })     holds GPT requests
  history()                                 holds each Codex account, with its auth_index
  retry({ account })
  reset({ account })
  panelLink({ page })
  openPanel({ page })
  optimizePrompt()
  Change
```
### Depends on
- CLIProxyAPI: tells the plugin of each answer, with its provider, account, and tokens

## Related work
Decisions: [a project is its Git repository](../../architecture/decisions/0010-a-project-is-its-repository.md), which holds for GPT requests from a session.
Designs: [a program names its project](../a-program-names-its-project/design.md), whose header these requests carry. [new model prices](../new-model-prices/design.md), whose rule for a model the list lacks this extends to GPT.
Other projects: cmod-web-ui's `UX.md` shows each Codex account's requests of 7 days. It joins them by `auth_index`, as it does for a Claude account.

## Overlaps
none

## Verification
1. `go test ./internal/runtime` in `cli`:
   - A GPT request counts under its model, its Codex account, and its project, live and read back from the log.
   - Its cached tokens count once.
   - A Codex account with a Claude account's name has its own row and its own hours.
   - A Codex account that is turned off keeps its row.
   - A failed GPT request changes no Claude account's status and writes nothing in the Log.
2. `go test ./internal/model` in `cli`: a GPT model's price, long price, fallback, and name.
3. `make -C cli -j2 check`, where a `DevProxy` test sends a `gpt-6.1-terra` request through a real proxy to a stand-in for OpenAI.

## Done when
- One `gpt-6.1-terra` call that names its project shows its tokens in the usage table under its model, its account, and its project: checks 1 and 3.
- constructor's GPT requests show under constructor on the live dashboard, after the release.

## Revisions
1. The first.
2. Jordan's words of 2026-10-16 on his Codex account.
