# A request sent again after a failure counts for its session and project

## Request
None of Jordan's posts. oneclaude's orchestrator hit it in devbox's request log of 2026-12-25, while it looked for why two of Jarvis's branches changed account.

## Related requests
none

## Problem
A person splits their usage by project or session, and requests are missing from the split. On 2026-12-25 at 13:19 local time a connection failed under two sessions. The proxy sent both requests again on other accounts. The lines of the two answers hold 115,950 and 193,034 written tokens, and no session, project, or cache key.

### Cause
1. The proxy reports each attempt of a request on its own, under one trace id.
2. `observe` deletes what the interceptor recorded of the request at the first report, so the second finds nothing.

**Root cause:** the plugin takes a request to have one attempt.
**Also causes:** nothing else, in the Board's threads and this project's designs.
**Proof:** a test sends one request that fails on one account and is answered on another. Without the change the answer has no session, and with it the answer has its session and cache key.
**Decided by:** oneclaude's orchestrator

## Why
The usage of a project holds every request it made.

## Goal
none

## Current state
The failure is logged with its session and project, and the answer without them.

## Solution
Only an answer ends a request's record. A failure leaves it for the next attempt.

## User's perspective
Usage by project, session, and agent type counts requests that were sent again. Lines logged before the fix stay as they are.

## UX
none

## Architecture
```
interceptBefore   records the request's session, by trace id
observe           writes one log line per attempt
├── a failure     keeps the record    <- deleted it before
└── an answer     deletes the record
```
The fault: the record ended with the first attempt instead of with the request. A request that is never answered leaves its record until the sweep that `interceptBefore` runs above 20,000 records, which drops those older than 30 minutes, as today for a request with no report.

1. It takes nothing from a second system.
2. The Module's Precedent is unchanged.
3. The work needs one fact, who sent the request. It is stored once.
4. Today's Architecture supports that.
5. No call is added.

## The proxy plugin, `cli/internal/runtime`
### Capabilities
- A person can split their usage by account, model, agent type, project, or time.

No line changes.
### Precedent
none changed
### API
No change.
### Depends on
- CLIProxyAPI, which reports each attempt

## Related work
Decisions: none
Designs: none
Other projects: none

## Overlaps
none

## Verification
1. `go test ./internal/runtime` in `cli`: both attempts of one request name its session and cache key.
2. `make -C cli -j2 check` passes.

## Done when
- A request that was sent again counts for its session: check 1.

## Revisions
1. The first.
