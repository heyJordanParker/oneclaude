# A mod sees which of its filters the pool has

Thread: #th_vm3yva5zq2be. Version: 0.15.0.

## Problem

totalrecall turns a session's recall on by adding a filter through oneclaude's mod. Every session with recall does this at each start, for as long as Jordan runs agents with recall. On 12-22 he force quit cmod at about #time:2026-12-22T11:36Z, sessions came back without their recall, and he set jarvis's again by hand (#th_lbfr2qplimr6).

`cmod log totalrecall` shows `addFilter` passing cmod's 30 s limit in the sessions of twelve agents between #time:2026-12-22T10:52Z and #time:2026-12-22T12:23Z, nearly all while the session started.

**The cause: the call waits for oneclaude to finish starting.** cmod runs no method of a mod before its `setup` returned. The caller's 30 s run out while `addFilter` has not begun, so nothing is saved and nothing is posted. Four runs on an isolated cmod, with a small mod that adds a filter as it starts:

| Run | Result |
| --- | --- |
| oneclaude's start held for 34 s | the caller gets the Log's own line, `addFilter passed its 30 s deadline`. `addFilter` begins 9 s after that |
| `cmod serve` stopped, only oneclaude and the small mod | `setup` takes 0.4 s and the call 2.2 s |
| `cmod serve` stopped, with cmod-claude-code, totalrecall and rulebook | `setup` takes 5.3 s, all of it in oneclaude's own question whether cmod-claude-code runs. The call takes 8.1 s |
| the same, with a `setup` that does not wait for that answer | `setup` takes 25 ms and the call 2.9 s |

The proxy's log fits it. oneclaude's own session started again at #time:2026-12-22T12:20Z, its call failed at 12:21:57, and the pool got its filter at 12:22:23. All 2,824 records in the proxy's log were answered 200.

So oneclaude owns up to 5 s of the wait. No run here reached 30 s without a hold: the rest is the time cmod and a loaded Mac take before a mod's `setup` begins, which #th_d6ejx74gt74p owns. A caller can still pass 30 s until that ships.

Three more faults make a slow start worse:

1. A second `addFilter` for the same filter answers at once while the first still waits. A run shows it, with no filter in the pool's record.
2. When the pool does not answer, `addFilter` resolves as if the pool had the filter, and nothing says otherwise later.
3. A record the pool missed waits for the pool's next change. A status that repeats the last change sends nothing.

## The mod, `src`

### Capabilities

This becomes `src/Capabilities.md`:

```diff
+- A person can see the pool's usage, pace, and agents under the prompt.
+- A person can see every account, and fix one that has trouble, in the Accounts view.
+- A person can see what their projects, agents, and accounts used.
+- A mod author can filter the requests and responses of a session.
+- A mod author can see which of a session's filters are saved, and which the pool took.
```

The last line is new. The others exist today.

### Precedent

This becomes `src/Precedent.md`. The filters copy Envoy: [external processing](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_filters/ext_proc_filter) runs them, and [xDS](https://www.envoyproxy.io/docs/envoy/latest/api-docs/xds_protocol) hands them to the proxy.

| Envoy | oneclaude |
| --- | --- |
| the control plane's wanted config | `saved` |
| a discovery response | the session record the mod posts |
| ACK: the proxy took it | the pool answers 200, and `taken` is what that record held |
| NACK with its error, and the last accepted config stays | the pool answers 400, the refused filter goes back to its `taken` form, and `addFilter` rejects |
| Client Status Discovery Service: what the proxy last accepted | `oneclaude/Filters` |

- Deviation: the mod pushes the record and the pool never asks for it <- the pool cannot reach a session on another computer.
- Deviation: no version and no nonce <- xDS needs them because many responses share one stream. Here each record is its own HTTP request, a session has one under way at a time, and its answer belongs to it.

Our own code that already does this: `totalrecall/Recall` answers `state()` from session code, and `oneclaude/Pool` tells `Change`. The new interface uses both names.

### API changes

This becomes part of `src/Module.md`:

```diff lang="ts" title="types/index.d.ts"
+'oneclaude/Filters': {
+  methods: { state(): { saved: readonly OneclaudeFilter[]; taken: readonly OneclaudeFilter[] } }
+  events: { Change: Record<string, never> }
+}
```

- `saved`: the filters oneclaude keeps for this session and brings to the pool by itself. A refused one leaves it.
- `taken`: the filters in the last record of this session that the pool answered with 200. It says what the pool last took, and not that the pool answers now.
- `Change` comes each time either list changes. `state()` asks nobody.
- `addFilter` and `removeFilter` keep their shape. Three behaviors change:
  - The filter is saved when the call begins, before the pool answers.
  - The same call made while the first is under way answers with the first.
  - A refusal reaches only the call whose filter was refused.
- A call that passes 30 s before oneclaude started has saved nothing yet. In the first run it still began once `setup` returned. A mod that finds its filter missing from `saved` can call again, and both calls share one answer.

### Depends on

- cmod: the session's state, `mods.isLoaded`, and `provide`.
- The plugin: `POST /plugins/oneclaude/session`, unchanged.

## Overlaps

none. totalrecall's Plan, `durable-recall`, reads both lists from this interface and keeps no copy.

## UX changes

- With cmod-claude-code: none. It draws the pool line and the Accounts view, as today.
- Without it: the pool line can come a moment after the prompt, where today the whole mod waits. `/accounts` typed before that opens the view as soon as it is there.

`docs/filters.md` gets the interface and the behaviors.

## Architecture

`setup` in `src/mod.tsx` returns without waiting for another mod. It asks whether cmod-claude-code runs, and adds the pool line and the Accounts view once that answer comes.

| Fact | Store | Its one writer | After a quit or reload | After a wipe of this computer |
| --- | --- | --- | --- | --- |
| `saved` | `session.filters`, in the session's state | `src/record.ts` | stays | gone, and each mod adds its own at its start |
| `taken`: pool, session id, filters | `session.taken`, in the session's state | `src/record.ts`, at a 200 | stays, and the post at the start confirms it | gone, until the first 200 |
| the record the last 200 answered, whole | memory of `src/record.ts` | `src/record.ts`, at a 200 | gone, so the start always posts | the same |
| the post under way, and the calls that wait for it | memory of `src/record.ts` | `src/record.ts` | gone. `saved` has the filter, and the start posts it | gone |
| what the pool runs | the plugin's record, one file a session | the plugin | stays | stays, on the pool's computer |

| Event | What `src/record.ts` does |
| --- | --- |
| `addFilter`, `removeFilter` | change `saved`, tell `Change`, and post once the post under way ends |
| the same call again, its post not ended | wait for that post, and give its answer |
| oneclaude starts, or the pool answers any status | post `saved`, unless the last 200 answered that same record |
| 200 | `taken` becomes the filters that post held, and `Change` if it differs. The calls it held resolve |
| 400 | find the refused filters, as below |
| no answer in 30 s, or another status | nothing changes. The calls resolve, and the next status posts again |
| a status ask failed | nothing |
| `/clear`, `/resume`, a fork | `taken` names another session, so it reads as empty until the new record's 200 |
| a quit between a save and its answer | the start posts `saved`, and its answer is handled as any other |

**A 400 refuses the whole record, so oneclaude finds which filter it was.** It starts from `taken` and posts again with one changed filter at a time, in order. A filter that gets 400 goes back to its form in `taken`, or leaves `saved` if it has none, and only its call rejects. Every other filter stays, whichever mod added it. The same steps run for a refused filter that was saved before a quit, so it cannot block the others.

**One post at a time.** A session's posts wait for each other, and Claude Code ends each within 30 s. A post that ended with no answer can still have reached the pool, so the record stays unconfirmed and is posted again until a 200. No retry loop, timer, or deadline is added.

## Verification

1. `bun test tests/mod.test.ts`, with one new test for each behavior, each failing before the change:
   - cmod's answer about cmod-claude-code never comes: `addFilter` still answers, and the pool has the filter
   - a held post: the filter is in `saved` and not in `taken`, a second equal call answers only when the post ends, and a restarted mod posts it
   - two mods add a filter during one held post, and the pool refuses one: that call rejects, the other resolves, and `saved` and `taken` hold the other
   - a refused filter saved before a restart: it leaves `saved`, and the good filters reach the pool
   - `removeFilter` during a held `addFilter`: the pool's last record lacks the filter
   - a failed status ask leaves both lists as they are, with no `Change`
   - a post with no answer goes again at a status that repeats the last change
   - a restarted mod has `taken` before any answer, and a fork has none until its own 200
2. `cmod check .` passes.
3. The stall that happened, in a session from `bun dev/session.ts` with cmod-claude-code loaded and a mod that adds a filter as it starts. Stop the dev `cmod serve`, and resume the session. oneclaude's `setup` returns in under 1 s, where 0.14.1 took 5.3 s.
4. The same session with its Claude Code killed right after `addFilter` begins, and the dev proxy stopped. After a resume and the proxy's start, the pool has the filter with no second call.
5. After the release, the check that totalrecall's Plan makes with cmod killed and Jordan's sessions open.

Undo: ship 0.14.1's `src` as 0.15.1. The plugin does not change.

## Done when

- A slow cmod-claude-code no longer holds up a filter. Check 1 and check 3 show it.
- A saved filter reaches the pool with no second call, through a stall or a quit. Check 1 and check 4 show it.
- One mod's refused filter never removes or blocks another's. Check 1 shows it.
- A mod can tell a filter the pool took from one still on its way, and hears each change. Check 1 shows it.
