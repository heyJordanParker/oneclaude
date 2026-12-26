# A person sees what each project used in one row, with its worktrees and subfolders in it

## Request
> okay, update our CLI proxy & sort this out; we need toh ave accurate data.
> <cite>Jordan, 2026-12-26, on the usage numbers</cite>

- "update our CLI proxy & sort this out": done. devbox runs CLIProxyAPI 8.1.38, and 0.16.4 prices every model.
- "we need toh ave accurate data": the usage says what was used, and by what. The totals are. The split by project is not, and this design corrects it.

The daily architecture review of 2026-12-26 found the wrong split. Jordan has not seen it yet.

## Related requests
> in that dashboard we want to track our stats similar to how the php# session is tracking them - time/tokens per commit and task, token usage per minute/hour
> <cite>Jordan, on the project dashboard</cite>

## Problem
A person splits their usage by project to see where it goes. They get a row for each folder name instead. Since 2026-12-17, 45 of 122 billion tokens stand under a name that is not their project's. php-sharp's worktree `engine` has a row of its own, and so has cmod-web-ui's subfolder `cli`. php-sharp and dent each have a worktree named `speed`, and one row holds the work of both. The last 30 days show 538 rows.

### Cause
1. A person split their usage by project and read a row named `engine`. The request log holds that name for sessions in a worktree of php-sharp.
2. The plugin names a project after the last part of the folder in the session's record. The mod puts the folder of the Git checkout there, and a worktree is a checkout of its own.
3. Claude Code told the first version nothing better than the folder. The design of 2026-12-24 kept a row for each worktree and said the Overviews add them up. The Usage table adds nothing up.

**Root cause:** oneclaude takes the folder a session works in for its project.
**Also causes:** two worktrees of one name in one row, which 0.13.17 patched for the usage of one project only, and an Overview with 0 tokens for an agent in a subfolder, which 0.16.1 patched.
**Proof:** two hidden Claude Code sessions, in a checkout and in a worktree of it, sent requests through a scratch proxy. With the record naming the repository, both stand in one row, `oneclaude`. On devbox, without it, such folders have rows of their own.
**Decided by:** oneclaude's orchestrator

## Why
A person who wants to spend less has to know which project spends.

## Goal
none

## Current state
The Usage table by project has a row for each folder name.

## Solution
A project is its Git repository. The mod reads the repository's name beside the checkout, the proxy counts by it, and the requests already logged get their repository once.

## User's perspective
Every worktree and subfolder of php-sharp counts as `php-sharp`. Work outside any repository, or in one with no `origin` remote, keeps its folder's name. The days already logged change too: of the last 30 days, 9 billion of 334 billion tokens move to Not recorded, because their folder's name can't say which project it was.

They give up the row of a single worktree in the table. A mod that asks by its path still gets the usage of one worktree.

## UX
Jordan opens Usage, picks 30 days and Project. He sees `dent` with 109 billion tokens and `php-sharp` with 90 billion on top, where `design`, `engine`, and `speed` stood between them before. He reads which project to look at first.

What changes on screen is which rows there are. No control, word, or layout changes. Jordan asked for accurate data. He has not seen or approved that a project is its repository.

```diff
 ## Split the usage
-Sees: one row per account, model, agent type, project, or time. Time picks hours, days, or weeks to fit the period. There is no split by Skill.
+Sees: one row per account, model, agent type, project, or time. A project is its Git repository, with all its worktrees and subfolders, or a folder outside any. Time picks hours, days, or weeks to fit the period. There is no split by Skill.
 Goes to: stays
```

## Architecture
```mermaid
flowchart TB
  subgraph session["each session's mod"]
    git["Git: the checkout's folder + the name of its origin remote"]
  end
  git -->|"session record: project, + repository"| records["the plugin's records"]
  records -->|"project: the repository's name, or the folder's"| log["requests.jsonl, + folder: the checkout's full path"]
  log --> table["Usage by project: one row per repository"]
  log --> path["usage of one full path: one checkout"]
```
The fault: one value, the folder, answered two questions: which project, and which checkout. Each line of the log now holds both, each under its own name.

`git config --get remote.origin.url` runs beside the `git rev-parse --show-toplevel` of today, once per folder a session starts in or moves to. Each took 11 to 49 ms in the hidden sessions, and they run together, so a session's start gets no slower.

The name is the last part of the remote's URL without `.git`. cmod names a session's repository from the same remote. On the 40 checkouts on the Mac that have a remote, both names are the same.

A line of the log keeps the checkout it was counted under. `folderOf`, which worked the path out from the session's record at each read, goes.

1. It takes nothing from a second system. The record still copies Envoy's xDS.
2. `src/Precedent.md` still holds. The plugin's has no change.
3. The work needs two facts for a request: its repository and its checkout. The log stores each once.
4. The record had no place for the repository. It gets one.
5. No call is added. `usage({ project })` with a name answers the whole repository, and with a full path one checkout.

**The requests already logged** are named once, on devbox, by a script that stays with the thread and never enters the repository:
- A request whose session cmod knows takes that session's repository and checkout: 107 of 122 billion tokens since 2026-12-17.
- An older one has no session. It takes a repository when three or more sessions worked in a folder of that name on that day, all in one repository. Tried on the requests whose session is known, this named 8,218 million tokens right and 67 million wrong. With one session as enough, it named 7,660 million wrong.
- A folder that only ever stood outside a repository keeps its name.
- Any other counts as Not recorded.

The script needs 3.5 processor seconds for a tenth of the log. It writes a new file while the proxy runs. In the restart that brings the new version, it adds the lines that came since, and the new file takes the old one's place. It starts again when the proxy replaced the log meanwhile. The old file stays as the undo until the numbers are checked.

On another person's computer the days before the update keep their folder names until they are 90 days old. Those logs hold no session's repository.

Two repositories of one name under different owners share a row. cmod knows no such pair among its 7,569 sessions.

New Decision, `docs/architecture/decisions/0010-a-project-is-its-repository.md`:
> # A project is its Git repository
>
> A person reads what a project used, wherever in it their agents work. So a project is the repository of a session's `origin` remote, by its name, and its worktrees and subfolders count in it. Work outside any repository counts under its folder's name.
>
> Rejected: a project for each checkout, because a worktree's name says nothing about its project, and two projects have worktrees of one name. Rejected: asking cmod for the repository, because a mod can't call the method that answers for a folder, and a session's own value can come later than its first record.

## The oneclaude mod, `src`
### Capabilities
- A mod author can filter the requests and responses of a session.
- A mod author can see which of a session's filters are saved, and which the proxy took.

No change.
### Precedent
Envoy, as `src/Precedent.md` says. No new deviation.
### API
- `addFilter` and `removeFilter`
- `oneclaude/Filters`: `state()` and `Change`

No change.
### Depends on
```diff
 - cmod: the session's state, `mods.isLoaded`, and `provide`.
-- Git: names the checkout a session's folder is in.
+- Git: names the checkout a session's folder is in, and its repository.
 - The plugin in the proxy: `POST /plugins/oneclaude/session`
```

## The proxy plugin, `cli/internal/runtime`
### Capabilities
- A person can split their usage by account, model, agent type, project, or time.
- A mod author can get the usage of one project.

No line changes.
### Precedent
none changed
### API
```diff
-POST /v0/management/plugins/oneclaude/session   { session, project, agents, filters }
+POST /v0/management/plugins/oneclaude/session   { session, project, repository?, agents, filters }
 POST /v0/management/plugins/oneclaude/retry     { auth_index }
 GET  /v0/resource/plugins/oneclaude/status.json
-GET  /v0/resource/plugins/oneclaude/usage.json  ?period, by, units, project=<folder name or full path>
+GET  /v0/resource/plugins/oneclaude/usage.json  ?period, by, units, project=<repository's name or full path>
```
A session whose mod is older than the proxy counts under its folder until it reloads.
### Depends on
- CLIProxyAPI, which reports each request

## oneclaude's program, `cli/cmd/oneclaude`
### Capabilities
- A mod author can show the accounts and their usage in any app.
- A mod author can get the usage of one session.
- A mod author can get the usage of one project.

No line changes.
### Precedent
none changed
### API
`oneclaude/Pool`: `status()`, `usage({ period, by, units, project? })`, `retry`, `reset`, `panelLink`, `openPanel`, `optimizePrompt`, and `Change`. No call changes. A name in `project` now takes the whole repository.
### Depends on
- The plugin in the proxy

## Related work
Decisions: none on what a project is
Designs:
- [project-by-checkout](../project-by-checkout/design.md): counted a subfolder under its checkout, and kept a row for each worktree. This design replaces it.
- [records-outlive-a-day](../records-outlive-a-day/design.md): keeps the record this design adds the repository to.

Other projects: none. The Overviews of cmod-web-ui and cmod-herdr-ui ask for each checkout by its full path, which still works.

## Overlaps
Which repository a session works in: cmod owns that. oneclaude reads the same remote, for the reason the Decision gives.

## Verification
1. `bun test tests/sessions.test.ts`: a session in a subfolder and one in a worktree send their repository, and one outside any sends only its folder.
2. `go test ./internal/runtime` in `cli`: two repositories with a worktree of one name stand in two rows, a repository and its worktree in one, a full path still answers one checkout, and all of it holds after a reload.
3. `make -C cli -j2 check` passes.
4. Three hidden sessions on the dev proxy, in a subfolder, in a worktree, and outside any repository: `usage.json?by=project` has one row for the first two and one for the third.
5. On devbox after the release: the same total tokens for each day as before, and no request whose session cmod knows stands under another name than its repository's.

## Done when
- A repository, its worktree, and its subfolder stand in one row, and two repositories with a worktree of one name in two: checks 1, 2, and 4.
- The requests already logged stand under their repository: check 5.

## Revisions
1. The first.
