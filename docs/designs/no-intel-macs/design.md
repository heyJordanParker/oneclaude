# oneclaude supports no Intel Mac, and CI runs on no Mac

Thread: #th_dqlxl7kltcm2. It replaces the Intel Mac that #th_dbb72yrmand3 put into CI.

## Problem

oneclaude promises that it runs on a Mac with an Intel processor, and it does not: the proxy crashes when it loads the plugin. Nobody has reported it. Every release still builds a program for those Macs, and every push is tested on one at GitHub. When GitHub has none free, or loses it halfway, the push waits.

Jordan refused all of that:

> I don't care about intel macs
> <cite>Jordan, in chat, 2026-10-14</cite>

> why the fuck would we run INTEL mac jobs? we don't care about intel macs & we don't want to waste time supporting those. That's retarded.
> <cite>Jordan, in chat about cmod's CI, 2026-12-07</cite>

> why do we even need a macos job in CI when we develop on a mac? is this practical? we're wasting a ton of time waiting of CI & I don't see any practical benefit from that.
> <cite>Jordan, in chat about cmod's CI, 2026-12-07</cite>

> get rid of it
> and don't recommend me stuff like that - do it; you own this
> <cite>Jordan, in chat about cmod's CI, 2026-12-07</cite>

### Cause

The proxy and the plugin are both Go programs in one process. On an Intel Mac, Go keeps its current goroutine in one fixed slot of each thread, so each program overwrites the other's: [golang/go#38692](https://github.com/golang/go/issues/38692), open since 2020.

With the plugin on an Intel build: [the CI run on GitHub's Intel Mac](https://github.com/heyJordanParker/oneclaude/actions/runs/51335352974) failed every proxy test with `fatal error: index out of range` in `main._Cfunc_store_host_api`.
Without it: the arm64 and Linux builds of the same code pass the same tests.

## cli

### Capabilities

none. A person on Apple silicon or Linux keeps everything.

### Precedent

none changes

### API changes

none

### Depends on

cmod, which decides the machines a mod can run on

## .github/workflows

### Capabilities

none. No User sees it.

### Precedent

cmod's own CI, which tests on Linux alone since Jordan's words above. The release branches stay as [release-branches/design.md](../release-branches/design.md) set them.

Deviation: cmod also publishes from Linux. oneclaude can't, because its plugin for the Mac is a C library that needs Apple's compiler.

### API changes

```diff
- A push to `release-<version>` tests that version, and releases it.
+ A push to `release-<version>` tests that version.
+ `dev/release.sh`, run on a Mac on that branch, releases it.
```

### Depends on

nothing new

## Overlaps

Which machines a mod can run on: cmod owns it, in the `machines` list of its `cli/src/program.ts`. oneclaude adds no check of its own.

## UX changes

`README.md` and `docs/installation.md` say "macOS 13 or later on Apple silicon, or Linux with systemd on arm64 or x64".

## Architecture

1. CI copies cmod's, and nothing else changes shape.
2. The Precedents hold.
3. The work needs one fact: the machines oneclaude runs on. cmod reads it from `package.json`.
4. Today that fact can't be said. `package.json` lists systems and processors apart, so "Linux on x64" also means "macOS on x64". cmod's list is where an Intel Mac leaves, so oneclaude works around nothing.
5. No call changes.

**CI is one job, on Linux.** It runs `make -C cli -j2 check`, the same command a push from the Mac runs first. So the Mac's tests run on the Mac, and Linux's at GitHub. It deletes the Mac job, the zig setup, and the workflow that starts a lost Mac again. It only reads the repository, because it no longer releases.

**A release runs on the Mac.** `dev/release.sh` already does the whole release there. The person or agent who releases pushes the branch, waits for CI on it, and runs the script. `docs/releasing.md` says so, as does the release fact in `.claude/CLAUDE.md`.

**The Intel program goes with cmod's change.** `cmod publish` fails when a program is missing for a machine on its list. So the ask to cmod is to take `darwin-x64` off that list. cmod then refuses oneclaude on an Intel Mac before anything runs, with the text it has for that today. Once a cmod with it is out, the `cc_darwin-x64` line leaves `cli/Makefile`, and the release has three programs. The rest does not wait for it.

**Time.** CI on a push took 2 to 6 minutes with the Mac, and took 55 seconds on Linux alone in [the trial](https://github.com/heyJordanParker/oneclaude/actions/runs/51461120603). A release moves its build to the Mac, where the three programs took three and a half minutes from an empty cache, with the Mac under heavy load.

**Undo:** `git revert` of the commit brings the Mac back.

The Decision it adds, `docs/architecture/decisions/0009-no-intel-mac-and-no-mac-in-ci.md`:

```markdown
# oneclaude supports no Intel Mac, and CI runs on no Mac

Go can't load a Go plugin into a Go program on an Intel Mac, and Jordan doesn't want time
spent on those Macs. oneclaude is built on a Mac, so its Mac tests run there before each
push, CI tests Linux, and a release runs on the Mac.

Rejected: an Intel Mac that only uses a proxy on another machine, because nobody does. A
Mac in CI, because every push waited for one and it repeated what already ran.
```

## Verification

1. CI passes on the branch with the one Linux job, and its log shows the proxy tests, the other Go tests, and `cmod check` passing. The trial of the same workflow passed.
2. A test broken on purpose makes that job fail. Seen in [the second trial](https://github.com/heyJordanParker/oneclaude/actions/runs/51461802184).
3. `make -C cli dist MACHINES="darwin-arm64 linux-arm64 linux-x64"` on the Mac writes the three programs. Passed.
4. `make -C cli -j2 check` passes on the Mac.
5. The next release goes out from the Mac by `docs/releasing.md`, on its own thread.

## Done when

- A push to `main` or `land/` waits for no Mac: check 1.
- The README and the installation guide promise no Intel Mac: `grep -rnE "darwin-x64|Intel" README.md docs/installation.md` prints nothing.
- A release builds no Intel program, once cmod's change is out: `cmod publish --dry-run .` lists three programs.

## Revisions

1. The install refused on an Intel Mac, which could still use a proxy on another machine.
2. No Intel Mac at all, by Jordan's words of 2026-12-07, and no Mac in CI.
