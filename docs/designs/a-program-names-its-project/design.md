# A program outside Claude Code counts under its project

## Request
none. Jordan was told of the gap under the web app's prototype: "$7,438 of yesterday's $14,572 came from requests that name no session."

> jesus christ; get it going. This is an internal tool; I shouldn't babysit this
> <cite>Jordan, 2026-12-26, in answer to it</cite>

- "get it going": the web app's page. Its largest row stays empty until these requests have a project.

## Related requests
> update our CLI proxy & sort this out; we need accurate data
> <cite>Jordan, 2026-12-26, on his usage</cite>

> sure but we want a breakdown by worktree too. build it
> <cite>Jordan, 2026-12-26, on the usage by project</cite>

## Problem
Jordan splits his usage by project to see what used his week, and the largest row is Not recorded: $8,832 of $14,572 on 2026-12-25. $7,438 of it came from requests that name no session.

### Cause
1. oneclaude takes a request's project from the record of its Claude Code session, and these requests have no session.
2. They come from constructor, which posts to the proxy's `/v1/responses` itself to tag pages and read pictures. In each full minute compared between 16:40 and 16:52 on 2026-12-26, the requests with no session and the calls to `/v1/responses` were equal in number: 72, 124, 102, 4, and 130.
3. constructor can't say its project, because oneclaude reads a project from nothing but a session's record.

**Root cause:** oneclaude was built for Claude Code's requests alone, while the proxy answers any program.
**Also causes:** nothing anybody met.
**Proof:** a test where a program names its project counts it under Not recorded before the change, and under that project after it.
**Decided by:** oneclaude's orchestrator

## Why
A person sees what each of their programs costs, beside what their agents cost.

## Goal
none

## Current state
Every request from outside Claude Code adds up as Not recorded.

## Solution
A program names its project in the `OpenAI-Project` header, as it does on OpenAI's API. oneclaude counts its requests under that name.

## Ways
| What he wants, and what Users have | `OpenAI-Project` | `User-Agent` | A session record from the program | A proxy key for each program |
| --- | --- | --- | --- | --- |
| Accurate data: the row names the project | yes | no | yes | yes |
| A program needs no code for oneclaude | yes | yes | no | yes |
| Split by project and by worktree stays | yes | yes | yes | yes |
| A person sets up nothing in the proxy | yes | yes | yes | no |

An HTTP library fills in `User-Agent` with its own name, so two programs on one library share a row. A record needs a session id and the proxy's management key.

## User's perspective
Their own programs show as projects. Requests from before a program names itself stay Not recorded, because the log holds nothing that says who sent them.

## UX
The table of usage gets a row for each such project, by project and by worktree. The line under it names one more kind of Not recorded: "from programs outside Claude Code that name no project". No control changes, and UX.md stays.

## Architecture
```
a program outside Claude Code
└── POST /v1/responses, /v1/messages, or /v1/chat/completions
+   └── OpenAI-Project: <its project>
        └── CLIProxyAPI
            └── oneclaude's plugin
                ├── the project of the session's record     first
+               ├── the project the header names            when no record gives one
                └── requests.jsonl, `project`
```
The plugin alone decides a request's project, in one place, as it logs the request. Nothing new is stored: the log's `project` holds the name. A line with no `folder` is no checkout, so the split by worktree shows the project's name.

1. It copies OpenAI's usage by project, where the same header names the project.
2. The proxy plugin's Precedent holds.
3. The one fact is the request's project. Its sender knows it.
4. Today's Architecture supports it: the plugin already reads who sent a request from its headers.
5. A program sends one header, on every endpoint.

## The proxy plugin, `cli/internal/runtime`
### Capabilities
No line changes. This one becomes true for programs too:
- A person can split their usage by account, model, agent type, project, or time.

Every other line stays as [Capabilities.md](../../../Capabilities.md) holds it.
### Precedent
none changed
### API
```diff
  X-Claude-Code-Session-Id    the session
  X-Claude-Code-Agent-Id      the subagent
  X-Claude-Code-Agent-Type    its type
+ OpenAI-Project              the project of a program with no session
```
### Depends on
- CLIProxyAPI: gives the plugin each request's headers

## Related work
Decisions: [a project is its Git repository](../../architecture/decisions/0010-a-project-is-its-repository.md) for work in a session, which comes first here.
Designs: [a project is its repository](../project-is-its-repository/design.md)
Other projects: constructor sends the header with its own name.

## Overlaps
none

## Verification
1. `go test ./internal/runtime` in `cli`: a program's request counts under the project it names, a session's project comes first, and both hold after a restart.
2. `make -C cli -j2 check`, whose `DevProxy` tests send such a request through a real proxy's `/v1/responses`.

## Done when
- A program that names its project has its row: checks 1 and 2.
- constructor's requests show under constructor on the dashboard, for a day after both ship.

## Revisions
1. The first.
