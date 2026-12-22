# A filter reached through cmod

Thread: #th_puehtdpgos75. Version: 0.14.0.

## Problem

`addFilter` takes only a url: a loopback port or a unix socket on the computer the pool runs on. So a mod that filters must find that computer itself. totalrecall reads `ANTHROPIC_BASE_URL`, matches its DNS answer against its own network interfaces, and listens on port 8320 there. Jordan asked, in #th_wiwu4i4e445m, that the shared chat go through cmod's shared machinery with no networking knowledge inside totalrecall, and approved that plan in #th_wiwu4i4e445m-2jkgpj. totalrecall's slice 2, #th_kifocjdw67md, waits on this.

## Modules

- The plugin, `cli/internal/runtime`: runs each session's filters on every request it routes. Depends on the new `cli/internal/cmod`.
- `cli/internal/cmod`, new: speaks `cmod serve`'s wire, JSON-RPC 2.0 over HTTP on `serve.sock`, as cmod's `dependencies.md` describes it for a program with no `connect()`. Both the plugin and `oneclaude serve` use it, so one client speaks the wire.
- `oneclaude serve`, `cli/cmd/oneclaude`: provides `oneclaude/Pool`. Its `provided` moves onto `cli/internal/cmod`, with no change to what it provides.
- The mod, `src/record.ts` and `types/index.d.ts`: checks each filter a session adds and sends it in the session's record.

Overlaps: none.

## Capability changes

```diff
-A filter lets another mod rewrite, answer, or watch the requests of a session it chose, and their successful responses. The filter is a program at an address on the pool's machine.
+A filter lets another mod rewrite, answer, or watch the requests of a session it chose, and their successful responses. The filter is a program at an address on the pool's machine, or the program that provides a cmod interface on any device cmod reaches.
```

User: another mod, today totalrecall.

## UX changes

No person sees a change. The change is to the mod-facing API, `docs/filters.md`:

```diff lang="ts" title="oneclaude: Public API"
 addFilter({ name, url, responses, timeoutSeconds, failOpen, observabilityMode })
+addFilter({ name, interface, metadata, responses, timeoutSeconds, failOpen })
```

- `interface` names a cmod interface, `<mod>/<Name>`, such as `totalrecall/Filter`. A filter names a `url` or an `interface`, never both, and `addFilter` rejects either mistake with the reason.
- `metadata` is any JSON object. oneclaude sends it, unchanged, with each call.
- Each request: oneclaude calls `<interface>.request(message, metadata)`. `message` is today's `{ request: { id, path, headers, body } }`, and the answer is today's: `headers`, `body`, or `immediateResponse`. It waits `timeoutSeconds`, and a failure counts as `failOpen` says, as a url filter's does.
- With `responses: true`: after a successful response ends, oneclaude calls `<interface>.response({ response: { id, body, endOfStream: true } }, metadata)` once. `body` is the list of events Claude Code read for a streamed request, or the one JSON body. oneclaude does not wait for it, and ignores its answer.
- `observabilityMode` stays url-only: an interface filter's response is already observed only.
- No new request fields. The session, the agent and the cache key stay in the `x-claude-code-session-id`, `x-claude-code-agent-id` and `x-oneclaude-cache-key` headers.
- The url form stays until a totalrecall release requires oneclaude 0.14.0. oneclaude's next release after that deletes it.

## Precedent

Envoy's external processing filter, which oneclaude's filters already copy, names its processor by cluster, and the cluster's service discovery finds where it runs. cmod's interfaces are that discovery here: `cmod serve` lists the programs that provide an interface, on this computer and on each device it reaches, and carries a call to the one named.

Deviation: the plugin takes a provider on the pool's own computer first, as Envoy's zone-aware routing prefers the local zone, and asks the other devices only when there is none. A call that names no provider makes `cmod serve` ask every device it reaches, over anyhost's relay, whenever its list is stale, so a slow device would hold a turn whose filter runs beside the pool.

A response goes once, whole, as ext_proc's `BUFFERED` response body mode does, because a streamed reply has hundreds of events and each cmod call costs milliseconds.

### What a request pays
Measured on cmod 31.0.6 through each computer's live `cmod serve`, with a throwaway provider that sends the whole body back, as a rewriting filter does:

| Pool to filter | 400 KB, median / 95th | 2 MB, median / 95th |
| --- | --- | --- |
| devbox to devbox | 8 / 19 ms | 33 / 66 ms |
| devbox to the Mac | 268 / 736 ms | 1,920 / 2,921 ms |

- 50 calls at 400 KB and 10 at 2 MB per row. Every body came back byte for byte as sent.
- totalrecall pays the first row. Its chat lives on devbox, `/root/.local/share/cmod/data/totalrecall/main`, and only the copy that holds the chat provides `totalrecall/Filter`. The Mac holds no chat.
- The second row works, and `docs/filters.md` will tell a mod to run its filter on the pool's computer. On devbox, `cmod serve` 31.0.6 answers `serve.sock`, and anyhost's program provides `cmod/Devices` there, which carries each message to the Mac over anyhost's relay.

## Architecture

```text
cli/internal/cmod/wire.go      <- added: open, post, poll, call and reconnect on serve.sock
cli/internal/runtime/filter.go <- a filter sends through its url or its interface
cli/internal/runtime/record.go <- a filter names exactly one of url or interface
cli/internal/runtime/plugin.go <- opens the cmod connection from its data folder's store
cli/cmd/oneclaude/rpc.go       <- provided moves onto internal/cmod
src/record.ts                  <- checked() takes interface and metadata
types/index.d.ts               <- OneclaudeFilter is the url form or the interface form
docs/filters.md                <- the interface form
```

- The plugin finds `serve.sock` as `oneclaude serve` does: the cmod store is two folders above its data folder, `<store>/data/oneclaude`.
- The plugin asks `$/providers` for the interface on its own device, whose id is in the store's `device.json`, then on every device when its own has none. It keeps the one it finds and names it in each `$/call`. When that program is gone, code `-32097`, the plugin looks once more and sends the call again. Several providers and none on its own device is a failure that names them.
- `timeoutSeconds` stays up to 120, the value totalrecall sets. cmod's 30-second deadline is in its own `connect()` client, and `cmod serve` sets none on a `$/call` from the wire.
- The plugin opens one connection, on the first call of an interface filter, and opens it again when `cmod serve` answers 410 or stops answering.
- A response with an interface filter keeps its events as they reach Claude Code. At its last event, the plugin spawns the one `response` call. A response Claude Code cancels sends nothing.
- With no `cmod serve` on the pool's computer, every call fails, and the filter counts it as `failOpen` says.

## Verification

- `make -C cli test`: a fake `cmod serve` on a unix socket answers `request`, and the tests check that the rewrite reaches the upstream, that a filter that does not answer in time fails open or refuses as set, and that `response` arrives once with the whole list of events after the last one.
- `bun test`: `addFilter` takes the interface form, and rejects a filter with both or neither of url and interface.
- `make -C cli test`, cache: one request goes through a url filter and an interface filter that rewrite it alike, and the body and the `x-oneclaude-cache-key` account choice that reach the upstream are the same, byte for byte.
- `make -C cli test`, provider choice: with a provider on the pool's device and one elsewhere, the plugin calls its own and asks no other device.
- Dev proxy, run once: the dev proxy's cmod store links to this Mac's `serve.sock`, a probe program provides `probe/Filter`, and a dev session's request carries the probe's rewrite while the probe hears its response once.
- devbox, after `cmod update oneclaude`: a throwaway program provides `probe/Filter` on devbox, then on the Mac, and one Mac session that added it sends a turn through the live pool to each. Each turn carries the probe's rewrite, and the probe hears its response once.
- devbox, after `cmod update oneclaude`: totalrecall's url filter keeps working, and `oneclaude --version` prints 0.14.0.

## Done when

- A mod adds a filter by interface name, and the pool calls the program that provides it, with no address in the mod: the dev proxy run above.
- It works with the pool on devbox and the session on the Mac: the devbox run above, once per place the filter runs.
- totalrecall's turns keep their cache hit rate: the turns line of totalrecall's hourly report, over the 24 hours after its release on the interface form, is no lower than over the 24 hours before it. The first 2 hours on 0.8.9 read 94.7%, and the 24-hour figure posts in #th_wiwu4i4e445m at #time:2026-12-22T14:10Z.
- A url filter works as it does today: `make -C cli test` and totalrecall's turns on devbox after the update.
- oneclaude 0.14.0 runs on devbox: `ssh -o BatchMode=yes devbox oneclaude --version` prints 0.14.0, and the version is posted in #th_wiwu4i4e445m.
