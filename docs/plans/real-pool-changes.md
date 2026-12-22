# Count only real changes of the pool

Thread: #th_s2fxswtqrj2b. Version: 0.14.1.

## Problem

Each open session, and each app that hears `oneclaude/Pool`, rereads the pool's status at every change the plugin counts. Over one minute on the live pool the plugin counted 58 changes, and 3 were real. Jordan's typing lags with 30 to 60 sessions open. Source: #th_2dvc6yekgv24-2sp6 and #th_uql643bakati.

The cause: `Status()` lists the pool's Codex accounts from a Go map, whose order is random, and sorts them by name alone. The pool holds two Codex accounts named `jordan`, one read and one not. They swap places at random, so the hash of an unchanged status differs, and `changed()` counts a change.

## Modules

- The plugin, `cli/internal/runtime`: no change to its Public API.
  - Capabilities: a session draws each change of the pool within a second. Unchanged.
  - Depends on: nothing new.

Overlaps: none.

## Capability changes

none

## UX changes

none. The two Codex rows of one name in the Accounts view also stop swapping places.

## Precedent

HTTP's strong ETag, which `status.json?after=<change>` already follows: a validator changes only when the content does, so the content is written in one fixed order. No deviation.

## Architecture

```diff lang="go" title="cli/internal/runtime/status.go"
-	for _, c := range p.codex {
+	for _, id := range slices.Sorted(maps.Keys(p.codex)) {
+		c := p.codex[id]
-	sort.Slice(st.Codex, ...by Name)
+	sort.SliceStable(st.Codex, ...by Name)
```

- Accounts of one name keep the order of their ids.
- No limit on how often a change is told. The rate was the bug, and a timer would delay real changes.
- No second rule in the mod or in `oneclaude serve`. Both follow the plugin's count, so the one fix reaches both, and open sessions need no reload.
- cmod asked for a change only when something a client draws changed. The 3 real ones in that minute each changed the pool line's own numbers, so no narrower count is needed.

## Verification

- `go test ./internal/runtime -run TwoCodexAccounts` in `cli/`: two Codex accounts of one name, 100 requests that change nothing, 0 changes counted. Without the fix it counts 24.
- `make -C cli test`: every test passes.
- The dev proxy loads the build and answers `status.json`.
- After the release, one minute on the live pool, comparing each answer with the one before: counted changes equal real ones.
- The CPU time of a fresh idle session with only cmod and oneclaude, over 90 s, as cmod measured it.

Undo: the proxy keeps its newest library, so a rollback ships 0.14.0's code as 0.14.2.

## Done when

- On the live pool, the changes counted in a minute equal the real ones.
- An idle session with only cmod and oneclaude uses under 1% of a core while other sessions make requests. It uses 1.4 to 1.9% now.
