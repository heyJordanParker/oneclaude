# A mod reads each account's requests by the hour, with the refused and failed ones

## Request
> can we get similar levels of data, improved UX, and a way better overall design quality of our web ui?
> <cite>Jordan, 2026-12-26, under pictures of oneclaude's dashboard</cite>

- "similar levels of data": every number of usage and accounts the dashboard shows. The web app reads oneclaude through `oneclaude/Pool`, which holds all of it but the requests by the hour and the log beyond one day. This design adds both.
- "improved UX" and "design quality of our web ui": the web app's own work, designed by its orchestrator.

> jesus christ; get it going. This is an internal tool; I shouldn't babysit this
> <cite>Jordan, 2026-12-26, on the web app's prototype</cite>

- "get it going": the page is approved to build, and it waits for this call.

## Related requests
none

## Problem
Jordan opens the web app's Usage page to see what used his week and which requests failed. The page can't show the requests of the last 7 days, because no call of `oneclaude/Pool` gives them. He has to open oneclaude's dashboard for them.

### Cause
1. The web app has no hourly requests. `oneclaude/Pool` answers `status()` and `usage()`, and neither holds them.
2. The dashboard reads them from the plugin's `history.json`, which existed two months before the interface. The interface was made from what the usage line and the Accounts view showed, and neither showed the hours.

**Root cause:** `oneclaude/Pool` was drawn from two screens, and not from what the plugin serves.
**Also causes:** nothing anybody met.
**Proof:** a test that asks the interface for the hours fails without the call and passes with it.
**Decided by:** oneclaude's orchestrator

## Why
A person sees in the app they already have open when requests were refused or failed, and on which account.

## Goal
none

## Current state
The hours and the 7-day log show only on oneclaude's dashboard.

## Solution
`oneclaude/Pool` gets `history()`. It answers what the dashboard draws from: each account's requests, outcomes, and tokens by the hour, and the log, for 7 days.

## Ways
| What he wants, and what Users have | `history()` on `oneclaude/Pool` | A new `by` of `usage()` | The web app reads `history.json` |
| --- | --- | --- | --- |
| The data the dashboard shows | yes | no | yes |
| The refused and failed requests | yes | no | yes |
| Works when the proxy moves to another machine | yes | yes | no |
| Every Capability of today stays | yes | yes | yes |

A `UsageTable` row holds tokens and cost, and no outcome. The proxy's address stands in Claude Code's settings, which oneclaude reads at each ask, so an app with its own copy breaks when it changes.

## User's perspective
The web app's Usage page can show the week's requests. Nothing they have changes.

## UX
none. oneclaude draws nothing new, and the web app's page has its own design.

## Architecture
```
the web app
└── oneclaude/Pool
    ├── usage({ period, by, units, project? })
+   └── history()                       answers { now, accounts, log } or null
        └── oneclaude serve             finds the proxy
            └── the plugin: history.json, counted from requests.jsonl
```
The plugin alone counts requests, and the program passes its answer on unchanged, as it does for `usage()`. Nothing new is stored or asked for on its own: the program asks the proxy only when an app calls.

On the live proxy the answer is 178 KB for six accounts and took 0.36 to 0.44 seconds over the network, so a page asks when it opens.

1. It copies what `usage()` does already. No second system comes in.
2. The interface has no Precedent of its own to break.
3. The one fact is the count per account and hour. The plugin stores it.
4. Today's Architecture supports it.
5. One action, one call, in the shape of `usage()`: the answer, or `null` when the proxy sends none.

## The oneclaude program, `cli/cmd/oneclaude`
### Capabilities
No line changes. This one becomes whole:
- A mod author can show the accounts and their usage in any app.

Every other line stays as [Capabilities.md](../../../Capabilities.md) holds it.
### Precedent
none changed
### API
`oneclaude/Pool`:
```diff
  status()
  usage({ period, by, units, project })
+ history()   answers { now, accounts, log } or null
  retry({ account })
  reset({ account })
  panelLink({ page })
  openPanel({ page })
  optimizePrompt()
  Change
```
### Depends on
- CLIProxyAPI, with oneclaude's plugin in it
- cmod: provides the interface

## Related work
Decisions: [everything works the same when the proxy runs on another machine](../../architecture/decisions/0006-the-proxy-can-run-on-another-machine.md). An app asks oneclaude and never the proxy.
Designs: none
Other projects: cmod-web-ui builds the page that shows the hours and the log.

## Overlaps
The log: `status()` holds its last 24 hours, for the Accounts view, and `history()` its 7 days. The plugin owns both, from one list.

## Verification
1. `go test ./cmd/oneclaude` in `cli`: `history()` answers what the proxy serves, and `null` once the proxy is down.
2. `make -C cli -j2 check` passes.

## Done when
- A mod reads each account's requests by the hour for 7 days: check 1, and after the release a call to `history()` on Jordan's Mac that answers the live accounts.

## Revisions
1. The first.
