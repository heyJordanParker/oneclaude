# One program reads the accounts' usage for every session on the computer

## Request

> Proper APIs from all mods - following the cmod precedent & cleanly exposing their functionality
> <cite>Jordan, 2026-12-16</cite>

`oneclaude/Pool` is that API. After this, oneclaude's own sessions use it too, instead of a second copy of what it does.

> it should run in parallel to our current code so I can swap & test freely; THEN we'll delete the original code after I review & approve
> <cite>Jordan, 2026-12-16</cite>

The usage line and Accounts that oneclaude draws while cmod-claude-code is off stay, and look and act as today. Only where they read from changes.

## Related requests

> our bars are still showing last & have some delay in sessions; double check our implicit & explicit state machines and make sure our speed is fast
> <cite>Jordan, 2026-12-13</cite>

A session gets the usage from the program in 2 ms, where the proxy takes 270 ms.

> those seem very correlated; the restart shouldn't wipe our settings OR last that long
> <cite>Jordan, 2026-12-13, on a restart after which requests skipped total recall</cite>

A session's filters go to the proxy again by themselves until it takes them, as today.

> make sure this is clean. A hardcoded limit rarely is. We want good concurrency & good performance. Not caches or limits.
> <cite>Jordan, 2026-11-03</cite>

This design adds no cache and no limit, and deletes one cache, `blocks.json`.

## Problem

A person wants their usage right and at once. The agents who keep it so fix the same reading in two places, because it is written twice: `oneclaude serve` in Go, and every session in TypeScript. 12 of the 22 fixes from 2026-12-13 to 2026-12-24 were to this reading.

Every open session also asks the proxy, so on 2026-12-24 it answered 69,300 usage requests in 3.6 hours for 1,920 changes, about 36 for each.

## Why

A fix to the reading is made once, and the usage shows sooner.

## Goal

none

## Current state

Every session asks the proxy for the usage and its blocks, also when cmod-claude-code draws them from the program. The answer also starts two other jobs: the session's record goes again when the proxy lacks it, and Claude Code is pointed at the proxy after a new install.

## Solution

Only `oneclaude serve` reads the usage. A session that draws gets it from the program. The two other jobs stop hanging on the usage, and each tries again by itself until it is done.

## User's perspective

- **They gain** a usage line that is right sooner after a session starts.
- **They keep** the line, Accounts, every button, filters, and the setup after an install.
- **They give up** one thing. While the program itself restarts, the line keeps the last usage, and Retry and Reset wait. That takes a few seconds, or up to 20 when the session that ran it was killed. With cmod-claude-code on, the usage already depends on that program today.

## UX

1. A person opens a session. The line shows the saved usage at once, and the newest right after.
2. An agent finishes. The line moves within a second, as today.
3. The proxy goes away. The line keeps the last usage and says so, as today, and clears by itself.

`src/UX.md`: none changes.

## Architecture

```text
proxy, with oneclaude's plugin
 ├── status.json, blocks <── oneclaude serve      one per computer, the only reader
 │                            └── oneclaude/Pool
 │                                 ├──> cmod-claude-code, Herdr, the browser   as today
 │                                 └──> a session that draws by itself         (new)
 └── session record      <── each session         its project, agents, filters
          a record the proxy did not take goes again after 1, 2, 4, 8, then each 16 s (new)

deleted from each session: the usage requests, the blocks reading, blocks.json,
                           Retry, Reset, the Usage table's request, the Optimize prompt
```

**The record** goes when a session starts, a filter changes, a subagent of a new type starts, or the project changes, as today. New: it goes again after a failed try, and when the user settings change, so a new proxy address gets it at once. A turned-off mod's filter leaves at the reload that turns the mod off, because a reload starts oneclaude again.

**The address.** While the user settings name no proxy, the session asks `status()` after the same waits, and writes the address once the program read the proxy. It never touches an address the person set.

**The program** takes over what only the sessions did right:
- A failed reading of the blocks is tried at the proxy's next answer, within 20 seconds. Today the program never tries it again.
- It asks as no named computer, so the plugin tells it to read every change of the blocks. Then it needs no `blocks.json`.
- It keeps each answer, also one that repeats the last change, so a session that starts reads a clock at most 20 seconds old. It still tells `Change` only for a change.
- It warns when the 25 seconds the proxy promised are over, as a session does. Today it adds 5.

**Open dashboard, Add account, and Sign in** stay in the session. Over ssh they copy the link, and only the session knows it runs over ssh.

The five questions:
1. The record copies Envoy, whose `retry_back_off` sets the waits before a failed xDS stream starts again. The reading copies VS Code's providers, as cmod's interfaces do.
2. Yes, for both Modules.
3. The usage, once per computer. Each session's record, once per session. The address, once in the user settings.
4. Yes. `oneclaude/Pool` has every call this needs.
5. Yes, each action has one call.

**Cost.** `status()` took 2 to 7 ms in 15 calls, and the proxy 211 to 313 ms in 8. The mod's 95 tests take 12 seconds, and no new one waits.

**Data.** `blocks.json` goes. Sessions still open on the older version read and write it until they reload, so the plugin keeps `reads_blocks` for them.

Decision `0010-one-program-reads-the-usage.md`:

> # One program reads the usage for the whole computer
>
> Many sessions run on one computer and show the same usage. So `oneclaude serve` alone reads it from the proxy, and everything that shows it or acts on an account asks `oneclaude/Pool`. A session talks to the proxy only about itself.
>
> Rejected: each session reading the usage, because every fix is then made twice. The program sending the sessions' records, because it would keep a second copy of what each session knows.

## The oneclaude mod, `src`

### Capabilities

none changes:

- A person can see their accounts' combined usage, pace, and agents under the prompt.
- A person can see every account, and fix one that has trouble, in the Accounts view.
- A person can see what their projects, agents, and accounts used.
- A mod author can filter the requests and responses of a session.
- A mod author can see which of a session's filters are saved, and which the proxy took.

### Precedent

Envoy, as `src/Precedent.md` says, with one row more:

```diff
+ | `retry_back_off`: the waits before a failed stream starts again | a record the proxy did not take goes again after 1, 2, 4, 8, then every 16 seconds |
```

### API

none changes:

- `addFilter` and `removeFilter`: add a filter to the session, or take it out.
- `oneclaude/Filters`: `state()`, and `Change`.

### Depends on

```diff
  - cmod: the session's state, `mods.isLoaded`, and `provide`.
- - The plugin in the proxy: its status, usage, and `POST /plugins/oneclaude/session`
+ - The oneclaude program: `oneclaude/Pool`, for the usage and every action on an account.
+ - The plugin in the proxy: `POST /plugins/oneclaude/session`
```

## The oneclaude program, `cli/cmd/oneclaude`

Its Module files are new, with a `CLAUDE.md` that imports them.

### Capabilities

```diff
+ - A person can set oneclaude up.
+ - A person can remove oneclaude.
+ - A mod author can show the accounts' usage.
+ - A mod author can fix an account that has trouble.
+ - A mod author can open the browser dashboard.
```

### Precedent

```diff
+ The oneclaude program copies VS Code's `FileSystemProvider`, as cmod's interfaces do:
+ one provider answers every reader, and tells them when to read again.
+ - Deviation: `Change` carries only the number of the change <- a reader that draws nothing reads nothing.
```

### API

none changes. `Module.md` lists it for the first time:

- `oneclaude install` and `oneclaude remove`: set oneclaude up, or take it out.
- `oneclaude serve`: provides `oneclaude/Pool`, with these calls:
- `status()`: the usage, the blocks, and why the last reading failed.
- `usage()`: the Usage table.
- `retry()`: clears an account's blocks and asks Anthropic about it.
- `reset()`: spends the reset an account holds.
- `openPanel()`: opens the dashboard or the sign-in page.
- `optimizePrompt()`: the text Optimize usage sends.
- `Change`: the usage or the problem changed.

### Depends on

- cmod: it runs the program and carries `oneclaude/Pool`.
- The plugin in the proxy: `status.json`, `usage.json`, and the retry and reset routes.

## Related work

- `docs/designs/filter-wait/design.md`, and the Decisions 0006, the proxy can run on another machine, and 0007, filters serve every mod: all hold.

## Overlaps

- The usage, the blocks, Retry, Reset, and the Optimize prompt: the program owns them.
- The panel's link and the drawings stand in oneclaude and elsewhere, until Jordan approves deleting oneclaude's drawings.

## Plan

1. The program reads the blocks again after a failure, keeps each answer, and warns on time.
2. The record and the address try again by themselves.
3. The session draws from `oneclaude/Pool`, and its own reading is deleted.
4. `docs/how-it-works.md`, `docs/usage.md`, `docs/filters.md`, and `docs/pool.md` say so.

All four ship in one release, so no version has a session without its record.

## Verification

- `go test -race ./cmd/oneclaude/` in `cli`: a blocks reading that fails once shows after the next answer, with no change between.
- `bun test`: today's tests of the line, Accounts, and Usage pass with a fake `oneclaude/Pool`.
- Two dev sessions on the dev proxy, with `oneclaude serve` and `cmod serve` restarted in turn: the line, Accounts, Retry, and Usage work after each.

## Done when

- A session sends the proxy no usage request, with cmod-claude-code on and off: `bun test tests/pool-line.test.ts`.
- A session that starts while the proxy is away has its filters at the proxy once it answers: `bun test tests/filters.test.ts`.
- After a new install the settings name the proxy, and an address the person set stays: `bun test tests/pool-line.test.ts`.
- With cmod-claude-code off, the line and Accounts follow each change, and every button works: `bun test`.
- `grep -rnE 'status\.json|usage\.json|auth-files|blocks\.json' src` finds nothing.

## Revisions

- 1: the first.
