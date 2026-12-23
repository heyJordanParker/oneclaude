# Every oneclaude test runs in one command, in under 90 seconds

Thread: #th_6msaxmmxxqgm. No version of its own: only tests, one constant's home, and CI change.

## Problem

The agent that changes oneclaude runs its suite before every push, several times a day, for as long as oneclaude is worked on. On Jordan's Mac, at a load of 260 to 370 on 12 cores, it waits about 4 minutes. Jordan's limit is 90 seconds for every kind of test together. A slow suite gets run less, and then a bug reaches the pool that every running agent uses.

| Part | On the Mac | Runs before a push |
| --- | --- | --- |
| `make -C cli test` | 164 s | yes |
| `cmod check .` | 64 s, and 96 s beside the Go tests | yes |
| 9 tests against a dev proxy | 11 s | only when an agent starts two servers by hand |
| 1 test of a dev session | 1 s | only when an agent asks for it |

**Cause of the 164 s:** `cmd/oneclaude` takes 143 s of it, and four tests take 147 s of that package's 154 s in a second run. Those four hash or check a management key with bcrypt at its default cost. Under Go's race detector one hash needs 0.9 s of a core. At this load it waits 23 s for that. At bcrypt's lowest cost it needs 0.016 s and took 0.6 s.

**Three tests failed today with no change behind them:**

- `TestUsageSplitsADayBySessionAndStepsOneProjectByTheMinute` changes its clock while the plugin's goroutine reads it, and the race detector fails it.
- `Optimize usage asks before...` reached Bun's own limit of 5 s, in a run beside the Go tests.
- `TestDevProxyAFilterCacheKeyStartsEveryChildOnItsParentsAccount` failed on the state of earlier runs. The dev proxy keeps one data folder, and its throttle test had taught it a limit of 1 Opus agent per account. On an empty data folder all 9 tests passed, in 12 s.

## cli

### Capabilities

none changes. `cli` has no `Capabilities.md`.

### Precedent

Envoy's integration tests: each run starts its own proxy with its own config and fake upstreams, so no run reads what another left. Deviation: one proxy serves all 9 tests, not one each <- they pass on one, and each start loads the machine.

### API changes

none

### Depends on

CLIProxyAPI, as today. The tests run the copy on the machine.

## The mod, `src`

### Capabilities

none

### Precedent

Envoy, as `src/Precedent.md` says. Nothing in `src` changes, only `tests/mod.test.ts`.

### API changes

none

### Depends on

cmod and the plugin in the proxy, as today.

## Overlaps

none

## UX changes

none

## Architecture

1. It copies Envoy's integration tests, and adds nothing bespoke.
2. The Precedent of `src` still holds.
3. The suite needs one fact per run: a proxy nobody used before. Each run makes it and deletes it.
4. Today's tests work around a shared proxy, with a 5-minute wait and two runs kept apart. The shared proxy goes, and both rules go with it.

The changes:

- **The key's hash:** `cmd/oneclaude` keeps the cost in one variable, bcrypt's default. The tests' `TestMain` sets the lowest. An install still hashes at the default.
- **The dev proxy tests start their own servers:** the first test builds `fakeanthropic`, copies `dev/config.yaml` into a temporary folder with free ports and empty folders, and starts both. The end of the run stops both. `HOME` is that folder too, so neither the live config nor a real login is in reach.
- **The throttle test runs last,** because it cools every Opus credential. Then one proxy serves all 9.
- **The environment switch `ONECLAUDE_DEV_PROXY` goes.** A machine with no `cliproxyapi` fails these tests and names the command that installs it. It never skips them.
- **CI installs CLIProxyAPI** from its release for Intel Macs, checked against the release's digest.
- **The racing test uses `testClock`,** the clock the other tests move safely.
- **Bun's limit of 5 s goes** from `tests/mod.test.ts`, with `setDefaultTimeout`. A slow machine then slows a test and never fails it.
- **One command:** `make -C cli -j2 check` runs the Go tests and `cmod check .` at once, with the dev session test on a Mac that runs cmod's service. CI has no such service, so that one test stays a test of the Mac.

What it costs: two more processes for about 12 s of a run. The Go tests and the mod's check use 11 s and 7 s of a core, so running both at once adds little load.

Rejected:

- `t.Parallel()` in the Go tests: it takes more cores from the other agents, and the hash would still be the work.
- Go's tests without the race detector: it found the clock race above.
- Emptying the shared dev proxy's data before each run: two runs at once would still share it.

## Verification

1. `make -C cli -j2 check` runs three times in a row, with the other agents working. Each passes, in under 90 s, with the 9 proxy tests and the dev session test in its output.
2. The key's cost: an install without the tests' setting writes a hash that starts with `$2a$10$`.
3. `lsof` shows no server left after a run, and `.target/dev/data` is unchanged.
4. A test that sleeps 6 s passes in `tests/mod.test.ts`, then is deleted.
5. CI passes on the branch, and its log shows the 9 proxy tests.

## Done when

- One command runs every test from a clean start in under 90 s on Jordan's Mac while the other agents work: check 1.

## Revisions

1. The first.
