# `oneclaude/Filters` answers other mods with plain data

Thread: #th_deuws36ousou. Version: 0.15.1. A fix, with no change to a Capability, the UX, or the money.

## Problem

totalrecall reads which filters the pool took to show recall in the footer. Every session with recall does this at each start. On oneclaude 0.15.0, `state()` rejects for every other mod once the pool took a filter, so the footer never shows recall. It holds the release of the recall fix Jordan asked for in #th_lbfr2qplimr6.

**The cause: `state()` answers values of `mod.state`.** cmod wraps each of those in a proxy that refuses a change in place. Claude Code copies an answer from one mod to another, and it cannot copy a proxy. The caller then reads "oneclaude did not answer in time".

Two live sessions on the dev proxy, each with a small second mod that adds a filter and reads `state()`:

| oneclaude | What the second mod got |
| --- | --- |
| 0.15.0 | `HooksError: oneclaude did not answer in time, so Claude Code went on without it.` |
| 0.15.0 with this fix | `saved` and `taken`, each holding its filter |

0.15.0's tests passed because they read the answer inside one program, where nothing copies it.

## The mod, `src`

### Capabilities

```diff
 - A mod author can see which of a session's filters are saved, and which the pool took.
```

No line changes. 0.15.0 promised this one and did not keep it.

### Precedent

Envoy's Client Status Discovery Service, as `src/Precedent.md` says. Its answer is a message of its own, never a view into the proxy's memory. No new deviation.

### API changes

none. `state()` answers the same shape.

### Depends on

cmod and the plugin in the proxy, as today.

## Overlaps

none

## UX changes

none

## Architecture

1. It copies one Precedent, Envoy, and adds nothing bespoke.
2. The Precedent of `src` still holds.
3. The work needs one fact, the session's saved and taken filters. `mod.state` keeps it once, and an answer is a copy of it.
4. Today's Architecture supports that.

`state()` in `src/record.ts` is the one place both lists leave the record, so the copy goes there:

```ts
const state = () => JSON.parse(JSON.stringify({ saved, taken: takenNow() }))
```

A filter is JSON already, because the mod posts it to the pool as JSON, so the copy loses nothing. cmod copies its own state to other mods the same way.

Rejected: a newer `@cmodjs/core`. oneclaude bundles 20.21.9 and the newest is 33.7.0, thirteen major versions on, for a fault one line fixes.

## Verification

1. `bun test tests/mod.test.ts`: the filter tests read `state()` through `structuredClone`, as Claude Code does. 8 of them fail on 0.15.0 with `DataCloneError`, and all pass with the fix.
2. `make -C cli test` and `cmod check .` pass.
3. On the dev proxy, a second mod in a live session reads `state()` after its `addFilter`, in a new session and in a resumed one. `taken` holds its filter both times.

## Done when

- In a live session, a second mod's `state()` answers with `taken` holding its filter, also after a resume: check 3.
- A test fails on 0.15.0's answer: check 1.

## Revisions

1. The first.
