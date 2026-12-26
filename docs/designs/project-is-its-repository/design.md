# A person sees what each project used in one row, and what each of its worktrees used

## Request
> okay, update our CLI proxy & sort this out; we need toh ave accurate data.
> <cite>Jordan, 2026-12-26, on the usage numbers</cite>

- "update our CLI proxy & sort this out": done, with CLIProxyAPI 8.1.38 and oneclaude 0.16.4.
- "we need toh ave accurate data": the totals are, since 0.16.4. The split by project is not, and this design corrects it.

> sure but we want a breakdown by worktree too
>
> build it
> <cite>Jordan, 2026-12-26, on the Proposal of revision 2</cite>

- "sure": a project is its Git repository, also for the days already logged.
- "a breakdown by worktree too": the Usage table has one split at a time, and Worktree becomes one more, beside Project. A worktree is a Git checkout, the main one included.

## Related requests
> in that dashboard we want to track our stats similar to how the php# session is tracking them - time/tokens per commit and task, token usage per minute/hour
> <cite>Jordan, on the project dashboard</cite>

## Problem
A person splits their usage by project to see where it goes. They get a row for each folder name instead. Since 2026-12-17, 45 of 122 billion tokens stand under a name that is not their project's. php-sharp's worktree `engine` has a row of its own, cmod-web-ui's subfolder `cli` too, and the worktrees named `speed` of php-sharp and dent share one.

### Cause
1. A person split their usage by project and read a row named `engine`. The request log holds that name for sessions in a worktree of php-sharp.
2. The plugin names a project after the last part of the folder in the session's record. The mod puts the folder of the Git checkout there, and a worktree is a checkout of its own.
3. Claude Code told the first version nothing better than the folder. The design of 2026-12-24 kept a row for each worktree and said the Overviews add them up. The Usage table adds nothing up.

**Root cause:** oneclaude takes the folder a session works in for its project.
**Also causes:** two worktrees of one name in one row, which 0.13.17 patched for the usage of one project only, and an Overview with 0 tokens for an agent in a subfolder, which 0.16.1 patched.
**Proof:** two hidden Claude Code sessions, in a checkout and in a worktree of it, sent requests through a scratch proxy. With the record naming the repository, both stand in one row. On devbox, without it, each has its own.
**Decided by:** oneclaude's orchestrator

## Why
A person who wants to spend less knows which project spends, and which of its worktrees.

## Goal
none

## Current state
Each folder name has a row.

## Solution
A project is its Git repository. The mod reads the repository's name beside the checkout, the proxy counts by it, and the requests already logged get their repository and worktree once. The table splits by either.

## User's perspective
Every worktree and subfolder of php-sharp counts as `php-sharp`. Work outside any repository, or in one with no `origin` remote, keeps its folder's name. Of the last 30 days, 9 of 322 billion tokens move to Not recorded, because their folder's name can't say which project it was.

Worktree shows `dent/design` apart from the rest of `dent`.

## UX
Jordan opens Usage, picks 30 days and Project. `dent` stands on top with 109 billion tokens, and `php-sharp` follows with 90 billion. Before, `design` stood on top with 95 billion, and `dent` had 4. He presses Worktree and reads that `dent/design` used most of it.

- **Worktree**, one more choice of the split, between Project and Time. Jordan asked for it. Its rows are `<project>/<folder>`, as `dent/design` and `php-sharp/speed`. The checkout named after its project is that name alone, `dent`, and so is a folder outside any repository. They add up to the project's row.
- **Not recorded**, under the table, names a third kind: "and from a folder whose name can't say which project it was". It shows under Worktree too.

```diff
 ## Split the usage
-Sees: one row per account, model, agent type, project, or time. Time picks hours, days, or weeks to fit the period. There is no split by Skill.
+Sees: one row per account, model, agent type, project, worktree, or time. A project is its Git repository, with all its worktrees and subfolders, or a folder outside any. A worktree's row names its project first, as in dent/design, and a project's main checkout has the project's name alone. Time picks hours, days, or weeks to fit the period. There is no split by Skill.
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
  log --> tree["Usage by worktree: one row per repository and folder name"]
  log --> path["usage of one full path: one checkout"]
```
The fault: one value, the folder, answered which project and which checkout. Each line of the log now holds both.

`git config --get remote.origin.url` runs beside the `git rev-parse --show-toplevel` of today, once per folder a session starts in or moves to. They run together, 11 to 49 ms each, so a session starts no slower.

The name is the last part of the remote's URL without `.git`. cmod reads the same remote, and both names match on all 40 checkouts on the Mac that have one.

`folderOf`, which worked the checkout out from the session's record at each read, goes.

1. The record still copies Envoy's xDS, and nothing comes from a second system.
2. `src/Precedent.md` still holds, and the plugin's.
3. A request needs two facts, its repository and its checkout. The log stores each once.
4. The record gets a place for the repository, which it lacked.
5. No call is added. `usage({ project })` with a name answers the whole repository, and with a full path one checkout.

**The requests already logged** are named once, on devbox, by a script that stays out of the repository. [logged-requests.md](logged-requests.md) says how each gets its repository and worktree, and how the new log replaces the old one.

On another person's computer the days before the update keep their folder names until they are 90 days old. Two repositories of one name share a row, and cmod knows no such pair. A worktree of one name on two computers is one row too.

New Decision, `docs/architecture/decisions/0010-a-project-is-its-repository.md`:
> # A project is its Git repository
>
> A person reads what a project used, wherever in it their agents work. So a project is the repository of a session's `origin` remote, by its name, and its worktrees and subfolders count in it. Work outside any repository counts under its folder's name.
>
> Rejected: a project for each checkout, because two projects have worktrees of one name. Rejected: asking cmod for the repository, because a mod can't call the method that answers for a folder.

## The oneclaude mod, `src`
### Capabilities
- A mod author can filter the requests and responses of a session.
- A mod author can see which of a session's filters are saved, and which the proxy took.
### Precedent
Envoy, unchanged.
### API
`addFilter`, `removeFilter`, and `oneclaude/Filters` with `state()` and `Change`. No change.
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

```diff
-- A person can split their usage by account, model, agent type, project, or time.
+- A person can split their usage by account, model, agent type, project, worktree, or time.
```
### Precedent
none changed
### API
```diff
-POST /v0/management/plugins/oneclaude/session   { session, project, agents, filters }
+POST /v0/management/plugins/oneclaude/session   { session, project, repository?, agents, filters }
 POST /v0/management/plugins/oneclaude/retry     { auth_index }
 GET  /v0/resource/plugins/oneclaude/status.json
-GET  /v0/resource/plugins/oneclaude/usage.json  ?period, by, units, project=<folder name or full path>
+GET  /v0/resource/plugins/oneclaude/usage.json  ?period, by=<+ worktree>, units, project=<repository's name or full path>
```
A session whose mod is older than the proxy counts under its folder until it reloads.
### Depends on
- CLIProxyAPI, which reports each request

## oneclaude's program, `cli/cmd/oneclaude`
### Capabilities
- A mod author can show the accounts and their usage in any app.
- A mod author can get the usage of one session.
- A mod author can get the usage of one project.
### Precedent
none changed
### API
`oneclaude/Pool`: `status()`, `usage({ period, by, units, project? })`, `retry`, `reset`, `panelLink`, `openPanel`, `optimizePrompt`, and `Change`. `by` also takes `'worktree'`, and a name in `project` now takes the whole repository.
### Depends on
- The plugin in the proxy

## Related work
Decisions: none on what a project is
Designs:
- [project-by-checkout](../project-by-checkout/design.md): counted a subfolder under its checkout, and kept a row for each worktree. Replaced by this design.

Other projects: cmod-claude-code draws the same table on its Accounts page, with its own list of splits, so its orchestrator adds Worktree there. The Overviews of cmod-web-ui and cmod-herdr-ui ask by full path, which still works.

## Overlaps
Which repository a session works in: cmod owns that, and oneclaude reads the same remote.

## Verification
1. `bun test tests/sessions.test.ts`: a session in a subfolder and one in a worktree send their repository, and one outside any sends only its folder.
2. `go test ./internal/runtime` in `cli`: two repositories with a worktree of one name stand in two rows, a repository and its worktree in one, by worktree each checkout has its own row under its project's name, a full path still answers one checkout, and all of it holds after a reload.
3. `make -C cli -j2 check` passes.
4. Three hidden sessions on the dev proxy, one in a subfolder, one in a worktree, and one outside any repository: `usage.json?by=project` has one row for the first two and one for the third, and `by=worktree` one for each. The dashboard shows both.
5. On devbox after the release: the same total tokens for each day as before, no request whose session cmod knows under another repository's name, and no request under another worktree than the folder cmod lists for its session.

## Done when
- A repository, its worktree, and its subfolder stand in one row, and two repositories with a worktree of one name in two: checks 1, 2, and 4.
- The requests already logged stand under their repository and their worktree: check 5.

## Revisions
5. cmod's list of sessions names the worktree of the days already logged, also of one that is gone, with a trial and a check. Revision 3 had neither, and revision 4 read transcripts, which our rules forbid.
3. Worktree is one more split of the table, as Jordan asked.
2. The line under the table names the third kind of Not recorded.
1. The first.
