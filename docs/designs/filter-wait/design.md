# A request waits for its filter's program while the program restarts

Thread: #th_owahuadqo5c3. Version: 0.15.2. It fixes a fault and changes how `addFilter` behaves for totalrecall, which relies on it.

## Problem

Jordan pays for a session's whole conversation again each time cmod's or totalrecall's program restarts on dev-nbg-1, where the pool runs. In the 24 hours to 2026-12-23T17:15Z that was 106 requests and 55.5 million tokens, sent between 12 seconds before and 10 seconds after a restart. totalrecall measured this for the cache goal of #th_wiwu4i4e445m.

`docs/filters.md` says oneclaude waits `timeoutSeconds` for each answer. totalrecall sets 120. oneclaude does not wait at all when no program provides the interface, and it gives up when the program stops before it answers. totalrecall sets `failOpen: true`, so the request then goes to Claude without recall.

### Cause

`Call` in `cli/internal/cmod/caller.go` looks for the program again only once, at once, and not at all after a call the program or cmod serve dropped.

A real `cmod serve` in a store of its own, and a small program that provides an interface, both stopped and started under a call:

| What happened during the call | With the cause, as today | With it taken away |
| --- | --- | --- |
| the program came 2 s later | failed after 0.1 s | answered after 2.4 s |
| the program stopped while it answered, and was back 1 s later | failed as it stopped | answered after 2.8 s |
| cmod serve and the program stopped, and both were back | failed as they stopped | answered after 3.3 s |
| the program stayed down, with a limit of 3 s | failed at once | failed after 3.0 s |

The second and third rows are the requests sent before a restart. A wait for a missing program alone does not cover them.

## cli

### Capabilities

none changes. `cli` has no `Capabilities.md`. `A mod author can filter the requests and responses of a session.` in `src/Capabilities.md` stays as it is.

### Precedent

Envoy's external processing filter, as `src/Precedent.md` says. Envoy calls that filter over gRPC, whose [wait-for-ready](https://grpc.io/docs/guides/wait-for-ready/) queues a call until its server is ready, while the call's deadline still applies. For a server that stopped before it answered, Envoy's `GrpcService.retry_policy` sends the call again.

### API changes

`addFilter` takes the same fields. `docs/filters.md` changes:

```diff
-- `timeoutSeconds` is how long oneclaude waits for each answer: 2 by default, up to 120.
+- `timeoutSeconds` is how long oneclaude waits for each answer: 2 by default, up to 120. With an `interface`, it includes the time your program or cmod is down, such as during a restart. When either stops before your program answered a request, oneclaude calls `request` again, so your program can get one request twice, with the same `id`. Once your program is down for `timeoutSeconds`, the next requests don't wait for it until it answers again.
```

`response` is still called once at most. It now also waits for a program that is down when the response ends.

### Depends on

cmod serve's `$/providers` and `$/call`, and its error codes `-32097`, no such program, and `-32099`, the connection closed.

## Overlaps

none

## UX changes

none

## Architecture

1. It copies one Precedent, Envoy over gRPC, and adds nothing bespoke.
2. The Precedent of the filters still holds.
3. The work needs one fact, whether a program provides the interface now. cmod serve holds it, and oneclaude asks for it.
4. Today's Architecture supports that. The loop is in `Call`, the one place an interface is called from.
5. `Call` waits and asks again. `CallOnce` waits, and never sends a call twice. The filter's code picks one by whether it sends a request or a response.
6. `Caller` keeps since when each interface's program is down. A call gives up once that is as long as its own limit, so an outage costs one wait. The first answer clears it.

While no program answers, `Call` looks again every 250 ms until the filter's time ends. A second program that provides the same interface is a mistake in the setup and not a restart, so it still fails at once.

**What it costs:** a request during a restart waits for the restart, a few seconds. When totalrecall's program stays down, the first requests wait 120 seconds, and every later one goes on at once, as today. totalrecall was down for 45 minutes once in 8 days, and a wait at each step would have made a turn of 30 steps an hour longer.

**Rejected:**

- cmod's `$/provider`, which answers once a program provides an interface. It does not cover a restart of cmod serve itself, so the loop would stay beside it.
- A wait at each request, which revision 1 had. totalrecall can lower its limit, but each step would still wait for it.
- A filter with a `url` waiting too. Nobody hit it.

## Verification

1. `go test ./internal/runtime -run 'Restarts|StoppedOn|StaysDown|NotToldTwice|WaitOnce'` in `cli`: the first three fail on 0.15.1, the fourth fails when a response is sent with `Call`, and the last fails on revision 1.
2. The four real restarts of the table above, on the built code.
3. `make -C cli -j2 check` passes.
4. On devbox after the release: over the next restart of either program, the log holds no failed totalrecall filter, and totalrecall's count of whole conversations near a restart drops to 0.

## Done when

- A request sent while the filter's program or cmod serve restarts reaches Claude with the filter's change, once the program is back within `timeoutSeconds`: checks 1 and 2.
- A request sent while the program stays down goes on unchanged after that time, when the filter has `failOpen`: checks 1 and 2.
- The next requests go on at once until the program answers again: check 1.

## Revisions

1. The first.
2. An outage costs one wait, and not one at each request, as totalrecall asked in #th_dqfsw3gvo4k2.
