# No text of oneclaude says "pool"

Thread: #th_jijmml3mxq54. It changes words only: no layout, control, or behavior.

## Problem

Every person who has oneclaude reads "pool", a word Jordan refused twice:

> "Pool" should say "Combined Usage" or something like that
> <cite>Jordan, in chat, 2026-10-16</cite>

> and we don't have a "pool" – stop coining new fukcing user facing terms
> <cite>Jordan, in chat, 2026-10-20</cite>

The bar's title became "Combined usage" after the first. The line under the prompt still says "pool unreachable" and "reading the pool", Settings lists it as "Pool usage", and the errors, the plugin's description, and the guides say "pool" throughout.

## src

### Capabilities

```diff
- - A person can see the pool's usage, pace, and agents under the prompt.
+ - A person can see their accounts' combined usage, pace, and agents under the prompt.
- - A mod author can see which of a session's filters are saved, and which the pool took.
+ - A mod author can see which of a session's filters are saved, and which the proxy took.
```

### Precedent

`src/Precedent.md` copies the same system, and says "proxy" for "pool".

### API changes

none. `oneclaude/Pool`, the widget's id `pool`, and the `pool` field of the status keep their names, because other programs and each person's saved widget place use them, and no person reads them.

### Depends on

cmod-claude-code draws the line and the Accounts view while it runs, from its own copy of these texts. It changes the same ones, as an ask of this thread.

## cli

### Capabilities

none

### Precedent

none changes

### API changes

none

### Depends on

nothing new

## Overlaps

The texts of the line and the Accounts view stand in oneclaude and in cmod-claude-code. #th_7x3btd4vsg76 removes oneclaude's copy once Jordan approves that.

## UX changes

Two words he already has take the place of "pool". **Combined usage** names the accounts' usage together. **The proxy** names the program that answers, as the install tab and the guides call it.

| Where | Today | Then |
| --- | --- | --- |
| the line, nothing answers | `pool unreachable` | `proxy unreachable` |
| the line, before the first answer | `oneclaude: reading the pool` | `oneclaude: reading accounts` |
| the widget's name in Settings | `Pool usage` | `Combined usage` |
| an error of Retry or Reset | `the pool rejected the management key` | `the proxy rejected the management key` |
| the same, for another version | `the pool runs oneclaude 0.10.0` | `the proxy runs oneclaude 0.10.0` |
| the same, for an unknown account | `The pool holds no account x.` | `The proxy holds no account x.` |
| Usage, below the table, and in the dashboard | `whose record never reached the pool` | `whose record never reached the proxy` |
| the dashboard, an account just added | `Not in the pool yet` | `No usage yet` |
| the proxy's own menu | `Your Claude pool, its accounts and the proxy` | `Your Claude accounts and the proxy` |
| the install, with a proxy elsewhere | `Claude Code uses the pool at <address>` | `Claude Code uses the proxy at <address>` |
| the plugin's description | `Every Claude subscription you have, as one pool:` | `Every Claude subscription you have, used together:` |
| a refused filter, and the debug log | `the machine the pool runs on` | `the machine the proxy runs on` |

`README.md` and the guides in `docs/` use the same two words. `docs/pool.md` keeps its file name, after the interface it documents.

```diff title="src/UX.md"
- ## Read any text of oneclaude (not built)
+ ## Read any text of oneclaude
```

## Architecture

1. It is a change of words, so it copies no system and adds no part.
2. The Precedents hold.
3. The work needs one name for each thing. The program is the proxy, and the usage is combined usage.
4. Today's code supports it: each text stands once in oneclaude.
5. No call changes.

No test, page, or command gets slower.

## Verification

1. The existing tests of these texts expect the new ones, and fail before the change. `make -C cli -j2 check` passes.
2. A search of `src`, `cli`, `.claude-plugin`, `README.md`, and `docs/*.md` finds "pool" only as a name in code or an address.
3. A dev Claude Code session with the dev proxy stopped: the line, Settings, and `/accounts` hold no "pool". The same with the proxy running.

## Done when

- The line, the Accounts page, Settings, and the dashboard never say "pool": check 3.
- The guides never say it, except for the interface's name: check 2.

## Revisions

1. The first.
2. The build. An account just added says "No usage yet" in the dashboard, because he asked what "read" means on 2026-10-16. `src/Precedent.md` says "proxy" too.
