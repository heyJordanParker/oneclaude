# A mod sees which of its filters the pool has

Thread: #th_vm3yva5zq2be. Version: 0.15.0.

## Problem

totalrecall turns a session's recall on by adding a filter through oneclaude's mod. Every session with recall does this at each start, for as long as Jordan runs agents with recall. After Jordan force quit cmod at about #time:2026-12-22T11:36Z, sessions ran without their recall, and he set jarvis's again by hand (#th_lbfr2qplimr6).

`cmod log totalrecall` shows `addFilter` or `removeFilter` passing cmod's 30 s limit in nine sessions between #time:2026-12-22T10:34Z and #time:2026-12-22T11:39Z. In that time the pool took all 192 session records it received, each within 26 ms, by the proxy's log. So the time was lost inside the session, before the post. In the same minutes the Log shows cmod passing its 10 s hook limit in oneclaude's sessions.

oneclaude makes that stall worse in three ways:

1. **It keeps an added filter only after the pool answers.** A quit during the wait loses the filter.
2. **A second `addFilter` for the same filter answers at once while the first still waits.** A run shows it: the second call answered, and the pool's record held no filter.
3. **When the pool does not answer, `addFilter` resolves as if the pool had the filter.** Nothing says otherwise later, so totalrecall's footer can show a recall no request gets.

What stalls the session is cmod's, in #th_d6ejx74gt74p. This Plan makes the stall harmless for filters.

## The mod, `src`

### Capabilities

This becomes `src/Capabilities.md`:

```diff
+- A person can see the pool's usage, pace, and agents under the prompt.
+- A person can see every account, and fix one that has trouble, in the Accounts view.
+- A person can see what their projects, agents, and accounts used.
+- A mod author can filter the requests and responses of a session.
+- A mod author can see which of a session's filters the pool has.
```

The last line is new. The others exist today.

### Precedent

This becomes `src/Precedent.md`. The filters copy Envoy: [external processing](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_filters/ext_proc_filter) runs them, and [xDS](https://www.envoyproxy.io/docs/envoy/latest/api-docs/xds_protocol) hands them to the proxy.

| Envoy | oneclaude |
| --- | --- |
| the control plane's wanted config | the session's saved filters |
| a discovery response | the session record the mod posts |
| ACK: the proxy took it | the pool answers 200 |
| NACK with its error, and the old config stays | the pool answers 400, `addFilter` rejects, and the filters before it stay |
| after a reconnect the client asks for its config again | after a failed status ask, the mod posts the record again |
| Client Status Discovery Service: what the proxy holds | `oneclaude/Filters` |

- Deviation: the mod pushes the record and the pool never asks for it, because the pool cannot reach a session on another computer.

Our own code that already does this: `totalrecall/Recall` answers `state()` from session code, and `oneclaude/Pool` tells `Change`. The new interface uses both names.

### API changes

This becomes part of `src/Module.md`:

```diff lang="ts" title="types/index.d.ts"
+'oneclaude/Filters': {
+  methods: { state(): readonly OneclaudeFilter[] }
+  events: { Change: Record<string, never> }
+}
```

- `state()` answers the filters the pool has for this session now, each whole, in order. It is empty until the pool took this session's record, and while the pool does not answer.
- `Change` comes each time that answer changes.
- `addFilter` and `removeFilter` keep their shape. Three behaviors change:
  - The filter is saved at the call, before the pool answers. It reaches the pool when the stall ends, even after the caller's 30 s, a reload, or a quit.
  - The same call made while the first is under way answers when the first ends, with its answer.
  - A refusal still rejects, and restores the filters before it.

### Depends on

- cmod: the session's state, `mods.isLoaded`, and `provide`.
- The plugin: `POST /plugins/oneclaude/session`, unchanged.

## Overlaps

none. totalrecall's Plan, `durable-recall`, reads the applied recall from this interface and keeps no copy.

## UX changes

none. `docs/filters.md` gets the interface and the three behaviors.

## Architecture

| Fact | Store | Its one writer | After a quit or reload | After a wipe of this computer |
| --- | --- | --- | --- | --- |
| the wanted filters | `session.filters`, in the session's state | `change` in `src/record.ts` | stays | gone, and each mod adds its own again at setup |
| the filters the pool has | the plugin's record, one file a session in its data folder | the plugin | stays | stays, on the pool's computer |
| what the mod knows of them | `memory.held`: pool, session id, filters | `src/record.ts` | empty, and the first post's 200 fills it | empty, and the first post's 200 fills it |

| Event | What `src/record.ts` does |
| --- | --- |
| `addFilter`, `removeFilter` | save the wanted filters, then post |
| 200 | set `held`, and tell `Change` if it differs |
| 400 | restore the wanted filters from before the call, and reject |
| no answer, or another status | empty `held`, tell `Change` if it differs, and post at the next status |
| a status ask failed | empty `held`, tell `Change` if it differs, and forget that the pool took the record, so the next status posts it again |
| `/clear`, `/resume`, a fork | `held` names another session, so `state()` is empty until the new record's 200 |

- One rule covers `held`: it holds what the pool's last answer proved. When the pool stops answering, the mod cannot know, so it says nothing is held.
- The last two rows cover a pool that comes back without its records. One that restarts keeps them, because the plugin loads its `sessions` folder at start.
- No retry loop, timer, or deadline is added. The status the mod already follows drives each post.

## Verification

1. `bun test tests/mod.test.ts`, with one new test for each behavior, each failing before the change:
   - a held post: a second equal `addFilter` answers only after it ends, and a refusal reaches both calls
   - a held post: the filter is already in the session's state, and a restarted mod posts it
   - a silent pool: `state()` stays empty, then holds the filter after the next status, with one `Change`
   - a pool that lost its records after a failed ask: `state()` empties with one `Change`, the record goes again, and its 200 fills `state()` with a second `Change`
   - a restarted mod: `state()` is empty until its first post's 200
   - `/clear`: `state()` is empty until the new session's record is taken
2. `cmod check .` passes.
3. In a session from `bun dev/session.ts`, with the dev proxy stopped, a mod adds a filter. `state()` is empty. The proxy starts, `Change` comes, and the next request goes through the filter.
4. After the release, the check that totalrecall's Plan makes with cmod killed and Jordan's sessions open.

Undo: ship 0.14.1's `src` as 0.15.1. The plugin does not change.

## Done when

- A filter added during a stall reaches the pool when the stall ends, with no second call. Check 1 and check 3 show it.
- `state()` never lists a filter after the pool stopped answering, or one it did not take. Check 1 shows it.
- A mod hears each change of it. Check 1 and check 3 show it.
