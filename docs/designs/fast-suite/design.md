# Every oneclaude test runs in one command, in under 90 seconds

Thread: #th_6msaxmmxxqgm. No version of its own: only tests, one constant's home, and CI change.

## Problem

The agent that changes oneclaude runs its suite before every push, several times a day, and on Jordan's Mac it waits about 4 minutes. Jordan's limit is 90 seconds for every kind of test together.

| Part | On the Mac | Runs before a push |
| --- | --- | --- |
| `make -C cli test` | 164 s | yes |
| `cmod check .` | 64 to 160 s | yes |
| 9 tests against a dev proxy | 11 s | only when an agent starts two servers by hand |
| 1 test of a dev session | 1 s | only when an agent asks for it |

**What all of that time is.** The work is small, and it waits for a core. At a load of 240 to 350 on 12 cores, one process gets 4 to 10% of a core:

| Part | Needs, in core seconds | Took |
| --- | --- | --- |
| one hash of a management key, in the Go tests | 0.9 | 23 s |
| `internal/runtime`, 99 tests one after another | 4.4 | 44 s |
| `bun test`, 94 tests in one file and one process | 2.0 | 34 to 73 s |
| `claude plugin validate`, which `cmod check` runs twice in a row, for the release and for the checkout | 2.1 each | 13 to 42 s each |

A part is slow for one of two reasons:

- **Work no test needs:** four tests in `cmd/oneclaude` hash or check a management key with bcrypt at its default cost. At the lowest cost one hash needs 0.016 s. The package went from 143 s to between 12 and 34 s, and what is left is mostly its calls of `lsof`. In `internal/runtime`, one test of the request log writes and reads 4,800 short lines to get past 1 MB, and took 16 to 19 s. With 960 long lines it took 10 s.
- **One after another:** the tests of `internal/runtime`, the mod's test file, and every stage of `cmod check`.

**Tests fail with no change behind them.** Each of these was seen, all but the first today:

| Test | Why it fails on right code |
| --- | --- |
| `TestARewrittenCredentialSignsItsAccountIn...`, #th_scocq6h5pfs5, the 0.15.0 release | it waits for the sign-in and reads the usage, which comes after it |
| `TestDevProxyAFilterCacheKey...` | the shared dev proxy had learned a limit of 1 Opus agent from earlier runs |
| `TestUsageSplitsADayBySession...` | it changes its clock while the plugin's goroutine reads it |
| `Optimize usage asks before...` | Bun's own limit of 5 s |
| `TestACopySignedOutByA401...` | a limit of 1 s of real time |
| `TestTheProgramReadsThePool...` | it ends while the program still writes into the folder the test deletes |
| `TestDevProxyRefusesANewSubagent...` | the login test before it removes its login, and the plugin's own listing can still hold it, so the pool has a third account with room |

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

Envoy, as `src/Precedent.md` says. Nothing in `src` changes, only `tests/` and `dev/session.ts`.

### API changes

none

### Depends on

- cmod and the plugin in the proxy, as today.
- `cmod check` running its stages side by side and `bun test` with `--parallel`: #th_76nwhm3fb2ne, an ask to cmod. Until it ships, the one command runs every test, and takes as long as `cmod check` does. This thread closes only after it.

## Overlaps

#th_scocq6h5pfs5, the test that failed the release run of 0.15.0. This design fixes it, and that thread closes with this one.

## UX changes

none

## Architecture

1. It copies Envoy's integration tests, and adds nothing bespoke.
2. The Precedent of `src` still holds.
3. The suite needs one fact per run: a proxy nobody used before. Each run makes it and deletes it.
4. Today's tests work around a shared proxy, with a 5-minute wait and two runs kept apart. Both rules go with it.

**The time:**

- **The key's hash:** `cmd/oneclaude` keeps the cost in one variable, bcrypt's default. The tests' `TestMain` sets the lowest. An install still hashes at the default.
- **`internal/runtime` runs its tests side by side,** with `t.Parallel()`. Each has its own plugin and folder. The three that set environment variables stay apart. The package went from 44 s to between 12 and 20 s, and needs no more of a core than before.
- **The mod's tests become six files,** by the part of the mod they test, with their shared helpers in one file beside them. Bun runs files side by side and never the tests of one file. The 94 tests went from 34 s to 9 s.
- **One command:** `make -C cli -j2 check` runs the Go tests and `cmod check .` at once. `cmod check` already runs the dev session test, once nothing skips it.

**The proxy tests start their own servers:**

- The first test copies `dev/config.yaml` into a temporary folder, with free ports and empty folders, and starts the fake Anthropic and the proxy. The end of the run stops both. `HOME` is that folder too, so neither the live config nor a real login is in reach.
- **They test this commit's plugin.** `make` builds the library from the checkout before the tests, as today. The tests copy that file into the empty plugin folder, so the proxy can load no other.
- **No request leaves the Mac.** The run's config names the fake Anthropic as the proxy's own outgoing proxy, `requests.proxy-url`, and it refuses every connection it is asked to open. The two fake accounts go to it directly. In a run, it refused `api.anthropic.com` for the login test, and 6 other hosts CLIProxyAPI reads at its start. The login test needs only that the account is listed, so it passes on the refusal.
- **The throttle test and then the login test run last,** because one cools every Opus credential and the other adds an account.
- **`ONECLAUDE_DEV_PROXY` goes.** A machine with no `cliproxyapi` fails these tests and names the command that installs it. It never skips them.
- **CI runs them in a job of its own, on Linux,** with CLIProxyAPI from its release, checked against the release's digest. The Mac job starts after it passes and runs every other test. GitHub's Mac has an Intel processor, where the proxy crashes as it loads the plugin: both are Go programs, and Go keeps its current goroutine in one fixed slot per thread there ([golang/go#38692](https://github.com/golang/go/issues/38692)).

**The dev session test keeps to itself:**

- `dev/session.ts` takes `--home <folder>`, and runs its tmux server from a socket in that folder. Without it, sessions share the home and the server they share today.
- The test makes a folder of its own, ends only that server, and deletes the folder once its programs have ended. Two ran at once beside another dev session, which stayed open.
- CI has no cmod service for this test to protect, so it runs on a Mac only, as today.

**No slow machine fails a test:**

- A wait for something to happen ends after a minute, which only a hang reaches, in place of 1, 3, or 5 s.
- The promise that a sign-in shows within a second keeps its own test. It runs on Go's `testing/synctest` clock, which moves only while the plugin itself waits. The plugin waits 1 ms for a login signed in again, and 51 ms for a new one.
- A test that says a filter costs no wait holds that filter open and sees the traffic go on, in place of a limit in milliseconds.
- Bun's limit of 5 s goes, with `setDefaultTimeout` in each test file.
- The racing test uses `testClock`. The test of the rewritten login waits for the usage it reads. The tests of the program wait for it to stop.

**What it costs:** a run needs 17 to 20 s of a core, about what the two halves need today, plus one Claude Code session for about 6 s and two servers for about 15 s.

**The trial:** The changes above ran in a throwaway copy, except CI, the limits in milliseconds, and deleting the dev session's folder. For `cmod check`, its own parts ran side by side: both validations, the type check, the linter, and `bun test --parallel=6`. Nothing was cached, and the other agents were working:

| Run | Load | Whole suite | Result |
| --- | --- | --- | --- |
| 1 | 240 | 41 s | all passed |
| 2 | 268 | 30 s | all passed |
| 3 | 259 | 32 s | all passed |

The same copy with today's `cmod check` took 159 s at a load of 250, and passed. So the 90 s need cmod's part. The test of the rewritten login passed 200 times in a row on the loaded Mac.

Rejected:

- Go's tests without the race detector: it found the clock race above.
- Emptying the shared dev proxy's data before each run: two runs at once would still share it.
- Changing how the plugin drops a removed login: the extra account lasts until its next listing, and nobody but this test hit it.

## Verification

1. `make -C cli -j2 check` runs three times in a row, uncached, with the other agents working. Each passes in under 90 s, with the 9 proxy tests and the dev session test in its output.
2. An install without the tests' setting writes a hash that starts with `$2a$10$`.
3. A plugin that answers a wrong Fable limit, built from the checkout, fails the proxy tests. Then it is reverted.
4. The fake Anthropic's log of a run shows `api.anthropic.com` refused.
5. After a run, no server or session it started is left, a dev session opened before it still runs, and `.target/dev/data` is unchanged.
6. The Go tests pass 5 times in a row, and the test of the rewritten login 200 times. That test fails when the plugin never reads the account's usage.
7. A test that sleeps 6 s passes in `tests/`, then is deleted.
8. CI passes on the branch, and its log shows the 9 proxy tests.

## Done when

- One command runs every test from a clean start in under 90 s on Jordan's Mac while the other agents work: check 1.

## Revisions

1. The first.
2. Every part's time is named, and a trial timed the whole suite. The dev session test and the proxy tests touch nothing shared. Seven tests that fail on right code are covered.
3. The build. The second a sign-in takes keeps a test. CI runs the proxy tests on Linux, because the proxy crashes on GitHub's Intel Mac.
