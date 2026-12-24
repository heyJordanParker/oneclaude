# Sessions stop asking for your usage, and oneclaude's old usage line and Accounts go

## Request
Jordan, 2026-12-24:

> Yeah, obviously delete this. This is half-assed work, not a new capability that needs review.

oneclaude's usage line, its Accounts view, and the requests in each session that feed them go.

> I don't need a separate approval either, are you insane? if this is ALREADY WORKING & this is DEAD CODE this shouldn't get 300 fcuking separate approvals. It needs ONE.

Jarvis gave that one approval the same day.

## Related requests
- "THEN we'll delete the original code after I review & approve" (Jordan, 2026-12-16). The order above settles it for oneclaude.
- "Today each session asks the proxy itself, so they work without cmod." (Jordan, 2026-12-24). A session still sends the proxy its own record, to the address in its own settings.

## Problem
Every open session asked the proxy for the usage of all accounts, and threw the answer away while cmod-claude-code drew it. On 2026-12-24 that was 69,300 requests in 3.6 hours. The code that fetches the usage stood twice, so agents fixed it twice: 12 of the 22 fixes from 2026-12-13 to 2026-12-24.

## Why
One copy is left to fix, and the proxy answers one program instead of every session.

## Goal
none

## Current state
cmod-claude-code draws the usage line and Accounts from oneclaude's program. oneclaude draws its own only in a session without cmod-claude-code.

## Solution
Delete the old drawings and the requests that feed them. A session's record, which holds its filters, now tries again by itself, because it went again only when an answer about usage came.

## User's perspective
The usage line and Accounts stay as they are with cmod-claude-code. Without it, a person sees neither until they install it, and the dashboard still shows their usage.

## UX
none

## Architecture
```text
proxy
 ├── oneclaude serve    the only reader of the usage
 │    └── cmod-claude-code, Herdr, the browser
 └── each session       sends its record, and again until the proxy takes it
```

1. The record copies Envoy's xDS, as `src/Precedent.md` says. The retry waits are the ones cmod restarts a program with.
2. That Precedent still holds.
3. The proxy needs each session's project, agents, and filters, once. The session holds them.
4. Today's code supports it. The record already knew what the proxy took.
5. No call changes.

A record goes at the start, and when the project, the agents, the filters, the running mods, or the proxy's address changes. One the proxy did not take goes again after 1, 2, 4, 8, then every 16 seconds. So does one that left out a filter because its mod does not run yet. A new install still points Claude Code at the proxy, once the proxy first answers.

cmod-claude-code adds `/accounts` itself, because the first mod that answers a command ends it. While oneclaude added it, a session that loaded oneclaude first opened nothing.

oneclaude does not name cmod-claude-code as a dependency. A mod that depends on oneclaude lists only its own dependencies in its marketplace, so Claude Code would find no cmod-claude-code there, and would not load oneclaude.

## The oneclaude mod, `src/`
### Capabilities
```diff
- A person can see their accounts' combined usage, pace, and agents under the prompt.
- A person can see every account, and fix one that has trouble, in the Accounts view.
- A person can see what their projects, agents, and accounts used.
  A mod author can filter the requests and responses of a session.
  A mod author can see which of a session's filters are saved, and which the proxy took.
```
cmod-claude-code's `Capabilities.md` holds the first three.
### Precedent
Envoy, unchanged.
### API
- `addFilter` and `removeFilter`
- `oneclaude/Filters`: `state()` and `Change`
### Depends on
cmod, and the plugin in the proxy.

## Related work
Decisions: [0005](../../architecture/decisions/0005-the-install-does-the-setup.md), the install still sets everything up. [0006](../../architecture/decisions/0006-the-proxy-can-run-on-another-machine.md), a session follows the address in its settings. [0008](../../architecture/decisions/0008-cmod-never-depends-on-oneclaude.md), nothing here makes cmod know oneclaude.
Designs: none

## Overlaps
Seeing the usage and Accounts stood in oneclaude and in cmod-claude-code. cmod-claude-code owns it now. Its `UX.md` holds what Jordan decided about those screens. `src/UX.md` keeps the lines the dashboard follows.

## Plan
1. The record's own retry, then the deletion, in one commit.
2. The `/accounts` command, once a release of cmod-claude-code adds it.

## Verification
- `bun test`: a record goes again by itself, a late filter joins, a session asks for no usage.
- A session with cmod-claude-code, started while the proxy is away: its record arrives once the proxy answers, and the usage line and `/accounts` draw.

## Done when
- `git grep -nE "views.add|widgets.add|usage.json" -- src` finds nothing: the old drawings are gone.
- `git grep -nE "slashCommand" -- src` finds nothing: oneclaude adds no command.
- `make -C cli -j2 check` passes.

## Revisions
- 4: deletes `/accounts` too, which cmod-claude-code now adds.
- 3: deletes the old drawings instead of feeding them from the program.
- 2: one program read the usage for the old drawings too.
- 1: refused, because usage and filters could go missing for up to 20 seconds.
