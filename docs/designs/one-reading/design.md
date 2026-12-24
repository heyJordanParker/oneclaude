# One program reads the accounts' usage for every session on the computer

## Request

> Proper APIs from all mods - following the cmod precedent & cleanly exposing their functionality
> <cite>Jordan, 2026-12-16</cite>

`oneclaude/Pool` is that API. oneclaude's own sessions now use it too, instead of a second copy of what it does.

> it should run in parallel to our current code so I can swap & test freely; THEN we'll delete the original code after I review & approve
> <cite>Jordan, 2026-12-16</cite>

The usage line and Accounts that oneclaude draws while cmod-claude-code is off stay. Only where they read from changes.

## Related requests

> WHY do we have a fucking 30 second delay? What is the root fucking cause??
> <cite>Jordan, 2026-12-23, on total recall's program restarting</cite>

> fix this before anything else; there's zero reason to delay this. It should take like 2 seconds.
> <cite>Jordan, 2026-12-24, on a stopped program's 10 seconds</cite>

A stopped `oneclaude serve` is back in about half a second. A session's filters reach a returned proxy in about one, where today it can take 16.

> make sure this is clean. A hardcoded limit rarely is. We want good concurrency & good performance. Not caches or limits.
> <cite>Jordan, 2026-11-03</cite>

This adds no cache, and deletes one, `blocks.json`.

## Problem

A person wants their usage right and at once. The reading is written twice, in `oneclaude serve` and in every session, so agents fix it twice. 12 of the 22 fixes from 2026-12-13 to 2026-12-24 were to it.

Every open session also asks the proxy. On 2026-12-24 it answered 69,300 usage requests in 3.6 hours for 1,920 changes.

## Why

A fix to the reading is made once, and the usage shows sooner.

## Goal

none

## Current state

Every session asks the proxy for the usage. The answer also starts two other jobs: a session's record, with its filters, goes again when the proxy lacks it, and Claude Code is pointed at the proxy after an install. While the proxy is away, both wait 1, 2, 4, 8, then 16 seconds.

`oneclaude serve` runs inside the session that started it first, and stops with it. If it is killed outright, cmod trusts its lock for 15 more seconds.

## Solution

Only `oneclaude serve` reads the usage, and the computer runs it, not a session. A session that draws asks it. The two other jobs try again by themselves until they are done.

## User's perspective

- **They gain** a usage line that is right sooner, and filters that work about a second after the proxy is back.
- **They keep** the line, Accounts, every button, filters, and the setup after an install.
- **They give up** two things. `oneclaude serve` runs from login on, in 15 MB of memory. And on a Mac whose proxy has a home-network address, macOS asks once more for Local Network access, because the program no longer runs under the terminal app. A proxy on the same computer or on Tailscale needs none.

## UX

1. A person opens a session. The line shows the saved usage at once, and the newest right after.
2. The proxy goes away. The line keeps the last usage and says so, as today, and clears about a second after the proxy is back.
3. The program is killed. The line keeps the last usage with no warning, because the program is back in half a second. A Retry pressed meanwhile waits for it, then runs.
4. The program stays away for over 2 seconds. The line warns "oneclaude not running since 14:05", where it warns today. A Retry or Reset that fails says so in a toast, as today. A Reset is never sent twice.

```diff title="src/UX.md, Work on while the connection is down"
- Sees: the last reading, with a warning beside it. Both recover by themselves once the connection is back.
+ Sees: the last reading, with a warning that names what is away: the proxy, or oneclaude's program. Both recover by themselves.
```

## Architecture

```text
proxy, with oneclaude's plugin
 ├── status.json, blocks <── oneclaude serve    a service (new), the only reader
 │                            └── oneclaude/Pool
 │                                 ├──> cmod-claude-code, Herdr, the browser
 │                                 └──> a session that draws by itself (new)
 └── session record      <── each session       tries again by itself (new)

deleted from each session: the reading, the blocks, blocks.json, Retry,
                           Reset, the Usage request, the Optimize prompt
```

**The service** is cmod's `isService`, as total recall, anyhost, and cmod run theirs. launchd or systemd starts it at login and whenever it exits, and cmod removes it with the mod. Killed twice within 10 seconds, it stays away 10 seconds on a Mac, by launchd's own rule.

**The record** goes when it changes, as today, and when the user settings change. While the proxy gives no answer, it goes again each second. When the proxy refuses it, it waits 1, 2, 4, 8, then 16 seconds, because each refusal costs the proxy 144 ms for the key.

**The address** is written once `status()` shows a proxy that answered, asked after the same 1 to 16 seconds. An address the person set stays.

**The program** takes over what only the sessions did right:
- It asks a proxy that is away each second.
- It reads the blocks again after a failure, at the next answer, within 20 seconds. Today it never does.
- It names no computer to the plugin, which then has it read every change of the blocks.
- It keeps each answer, so a new session's clock is at most 20 seconds old, and warns when the proxy's 25 seconds are over. Today it adds 5.

**Open dashboard, Add account, and Sign in** stay in the session, because only it knows to copy the link over ssh.

The five questions:
1. The record copies Envoy, the reading VS Code's providers, as cmod's interfaces do.
2. Yes, for both Modules.
3. The usage, once per computer. Each session's record. The address, in the user settings.
4. Yes. `oneclaude/Pool` has every call this needs.
5. Yes, each action has one call.

**Time and cost.** On this Mac, launchd restarted a killed test service in 20 and 27 ms, and cmod's holder started its program in 227 to 458 ms. On devbox a cmod service was back in 322 ms. The first reading takes the proxy 211 to 313 ms, and the line keeps the last one until then. `status()` takes 2 to 7 ms.

**Data.** `blocks.json` goes. Sessions on the older version use it until they reload, so the plugin keeps `reads_blocks`.

Decision `0010-one-program-reads-the-usage.md`:

> # One program reads the usage for the whole computer
>
> Many sessions on one computer show the same usage. So `oneclaude serve` alone reads it from the proxy, as a service that no session's end stops. Everything that shows the usage, or retries or resets an account, asks `oneclaude/Pool`.
>
> Rejected: each session reading it, because every fix is then made twice. The program sending the sessions' records, because it would keep a second copy of what each session knows.

## The oneclaude mod, `src`

### Capabilities

none changes:

- A person can see their accounts' combined usage, pace, and agents under the prompt.
- A person can see every account, and fix one that has trouble, in the Accounts view.
- A person can see what their projects, agents, and accounts used.
- A mod author can filter the requests and responses of a session.
- A mod author can see which of a session's filters are saved, and which the proxy took.

### Precedent

```diff
  Envoy, as `src/Precedent.md` says.
+ | `retry_back_off` | a record goes again each second without an answer, and after 1 to 16 seconds when refused |
```

### API

none changes:

- `addFilter` and `removeFilter`: add a filter to the session, or take it out.
- `oneclaude/Filters`: `state()`, and `Change`.

### Depends on

```diff
  - cmod: the session's state, `mods.isLoaded`, and `provide`.
- - The plugin in the proxy: its status, usage, and `POST /plugins/oneclaude/session`
+ - The oneclaude program: `oneclaude/Pool`.
+ - The plugin in the proxy: `POST /plugins/oneclaude/session`
```

## The oneclaude program, `cli/cmd/oneclaude`

Its Module files are new.

### Capabilities

```diff
+ - A person can set oneclaude up.
+ - A person can remove oneclaude.
+ - A mod author can show the accounts' usage.
+ - A mod author can fix an account that has trouble.
+ - A mod author can open the browser dashboard.
```

### Precedent

VS Code's `FileSystemProvider`: one provider answers every reader, and tells them when to read again. Deviation: `Change` carries only the change's number.

### API

none changes:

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

- cmod: it runs the service and carries `oneclaude/Pool`.
- The plugin in the proxy: `status.json`, `usage.json`, and the retry and reset routes.

## Related work

- `docs/designs/filter-wait/design.md`, and the Decisions 0006, the proxy can run on another machine, and 0007, filters serve every mod: all hold.

## Overlaps

- The drawings stand in oneclaude and cmod-claude-code until Jordan approves deleting oneclaude's. Both read one program, so its fault shows in both.

## Plan

1. The program becomes a service, with the four changes above.
2. The record and the address try again by themselves.
3. The session draws from `oneclaude/Pool`, and its own reading is deleted.
4. The pages in `docs/` say so.

All ship in one release, so no version has a session without its record.

## Verification

- `go test -race ./cmd/oneclaude/` in `cli`: a blocks reading that fails once shows after the next answer.
- `bun test`: today's tests of the line, Accounts, and Usage pass with a fake `oneclaude/Pool`.
- Two dev sessions, with `oneclaude serve` and `cmod serve` restarted in turn: the line, Accounts, Retry, and Usage work.
- The service killed once, on this Mac and on devbox: `status()` answers within 2 seconds.

## Done when

- A session sends the proxy no usage request, with cmod-claude-code on and off: `bun test tests/pool-line.test.ts`.
- A session that starts while the proxy is away has its filters there within 2 seconds of its return: `bun test tests/filters.test.ts`.
- After an install the settings name the proxy, and an address the person set stays: `bun test tests/pool-line.test.ts`.
- With cmod-claude-code off, the line and Accounts follow each change, and every button works: `bun test`.
- `grep -rnE 'status\.json|usage\.json|auth-files|blocks\.json' src` finds nothing.

## Revisions

- 2: the program is a service, back in half a second instead of up to 20, and filters reach a returned proxy in about one. Revision 1 was refused for both waits, and for not saying what a person sees meanwhile.
- 1: the first.
