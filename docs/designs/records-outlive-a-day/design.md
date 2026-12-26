# A session keeps its project and its filters after the proxy restarts

## Request
None of Jordan's posts. oneclaude's orchestrator hit it in devbox's request log during the daily architecture review of 2026-12-26.

## Related requests
> okay, update our CLI proxy & sort this out; we need toh ave accurate data.
> <cite>Jordan, 2026-12-26, on the usage numbers</cite>

## Problem
A person splits their usage by project, and their agents' filters bring them their recall. Both come from the record each session's mod sends the proxy. On 2026-12-26 the proxy restarted at 04:57 local time, and a session of the `offers` worktree had no record left. Its next 4,835 requests, 92 million tokens, count under no project. A session with a filter loses it the same way.

### Cause
1. The proxy restarted and read the records from its data folder. The file of that session was gone, and so were those of 3,263 of the 3,572 sessions that counted under a project since 2026-12-17.
2. cmod deleted them. `cmod serve` keeps each session's values in `data/<mod>/sessions/<session id>.json`. Since 2026-12-23 it deletes each file there that is a day old and names no transcript on this computer, 30 seconds after its start and then once a day.
3. The plugin keeps its records in `data/oneclaude/sessions/<session id>.json`, and a record names no transcript.

**Root cause:** the plugin's records and cmod's session values share one folder and one file name, and each program takes the folder for its own.
**Also causes:** nothing else anybody met, on the Board and in the designs of oneclaude, cmod, anyhost, cmod-claude-code, cmod-web-ui, and totalrecall.
**Proof:** cmod's own cleanup, run on a scratch folder, deleted a 25 hour old record in `sessions` and kept the same one in `records`.
**Decided by:** oneclaude's orchestrator

## Why
An agent keeps its recall, and a project's usage holds all its requests.

## Goal
none

## Current state
A session whose record has not changed for a day loses its project and its filters at the next restart of the proxy, until its mod sends the record again.

## Solution
The plugin keeps its records in a folder of its own, `records`. The first load moves the ones that are left.

## User's perspective
Nothing they do changes. Requests that already count as Not recorded stay so.

## UX
none

## Architecture
```
~/.local/share/cmod/data/oneclaude/
├── sessions/<session id>.json   cmod: a session's values      <- held the records too
└── records/<session id>.json    the plugin: a session's record    <- new
```
The fault: two programs wrote the same path, and only cmod had said that it owns it. Each folder now has one writer.

1. It takes nothing from a second system.
2. The Module's Precedent is unchanged.
3. The work needs one fact, what a session told the proxy. It is stored once.
4. Today's Architecture supports that once the folder has one owner.
5. No call is added.

A load moves a file only when it is a record of the session it is named after, so cmod's own files stay. A move keeps the file's time, so a record still goes 30 days after its last change.

Rejected: a change in cmod's cleanup. That folder is cmod's by its own documentation.

## The proxy plugin, `cli/internal/runtime`
### Capabilities
- A person can split their usage by account, model, agent type, project, or time.
- A mod author can keep a session's filter through a restart.

No line changes.
### Precedent
none changed
### API
No change.
### Depends on
- cmod, whose data folder holds the plugin's files

## Related work
Decisions: none
Designs: none
Other projects: none

## Overlaps
none

## Verification
1. `go test ./internal/runtime -run Record` in `cli`: a record moves out of `sessions`, cmod's own file stays, and both an old and a new record are read after `sessions` is deleted.
2. cmod's cleanup runs on the data folder of a dev proxy with a record 25 hours old. After the proxy's restart, a request of that session names its project.
3. `make -C cli -j2 check` passes.

## Done when
- A session at work for more than a day keeps its project and its filters after a restart of the proxy: checks 1 and 2.

## Revisions
1. The first.
