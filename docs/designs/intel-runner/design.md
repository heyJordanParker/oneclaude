# oneclaude's CI runs on GitHub's Intel Mac runner

Thread: #th_dbb72yrmand3. System work, with no change to a Capability, the UX, or the money. It raises no version.

## Problem

oneclaude's orchestrator puts a fix on `main` only after its CI run passes, and the run on `main` publishes the version. The one CI job asks for `macos-latest`, an arm64 Mac. On 2026-12-22 GitHub gave that job no runner within 15 minutes in the first four attempts for 0.15.1, and in the run on `main` that followed. No test ran in those attempts, and each was started again by hand. 0.15.1 waited from 17:06Z to 18:23Z for one green run, then was published by hand from a Mac.

**The cause: the job waits for the one kind of Mac GitHub ran out of.** The same day, GitHub's Intel Mac runner started within a minute, four times out of four.

## .github/workflows

### Capabilities

none. It is how a finished version reaches the people who use it, and no user sees it.

### Precedent

GitHub Actions' standard hosted runners, as today. The job names a runner from GitHub's own list, `macos-26-intel`. No deviation.

### API changes

none. The same pushes start it, and `main` publishes a new version as before.

### Depends on

GitHub's hosted runners, `cli/Makefile`, and `cmod publish`, as today. New: the action `mlugg/setup-zig`, in place of Homebrew's zig.

## Overlaps

none

## UX changes

none

## Architecture

1. It copies one Precedent, GitHub's hosted runners, and adds nothing bespoke.
2. That Precedent still holds for the whole workflow.
3. The work needs one Mac, because the macOS plugin builds with Apple's clang. `cli/Makefile` builds all four machines from any one Mac, so the Mac's own processor does not matter.
4. Today's Architecture supports that. Only the runner's name ties the job to arm64.

Three changes in `.github/workflows/ci.yml`:

```diff
-    runs-on: macos-latest
+    runs-on: macos-26-intel
```

```diff
-          brew install zig
+        uses: mlugg/setup-zig@d1434d08867e3ee9daa34448df10607b98908d29 # v2.2.1
+        with:
+          version: 0.16.0
+          use-cache: false
```

```diff
+          echo "ZIG_GLOBAL_CACHE_DIR=$RUNNER_TEMP/zig-cache" >> "$GITHUB_ENV"
+          echo "ZIG_LOCAL_CACHE_DIR=$RUNNER_TEMP/zig-cache" >> "$GITHUB_ENV"
```

- **zig comes from the action.** Homebrew has no built zig for an Intel Mac and compiles LLVM instead, which passed 15 minutes unfinished. The action downloads zig and checks its signature. It is pinned to a commit, because the job's token can write to the repository.
- **zig's cache moves out of the checkout.** The action puts it there, and `cmod publish` refuses it as prebuilt binaries.

What it costs:

- **The Go tests run on Intel in CI.** The orchestrator still runs `make -C cli test` on an arm64 Mac before each push.
- **GitHub ends its Intel Macs in 2027.** It gives August 2027 for `macos-15-intel`. The job then needs another runner name, and fails with an error until it gets one.

Rejected:

- Both runners, first one wins: GitHub Actions has no such choice, so it needs two jobs and a lock on the release.
- A Linux runner: Apple's clang and SDK do not run there.
- A larger or self-hosted Mac: the first costs money, and the second is a machine to maintain.
- Starting failed runs again by a script: it waits for the same missing Macs.

## Verification

1. A push to `land/th_dbb72yrmand3` holding this workflow and a release build that publishes nothing: every step passes. [Run 51144623324](https://github.com/heyJordanParker/oneclaude/actions/runs/51144623324) did, in 9 minutes, with all four programs built.
2. The `oneclaude-darwin-arm64` that the Intel Mac built runs on an arm64 Mac: `--version` prints the version, and `codesign -v` accepts the program and the plugin inside it.
3. After the push to `main`, its run starts without a wait and passes. It publishes nothing, because the version is released already.
4. The next version's run on `main` publishes it, and `gh release view` lists its files.

## Done when

- A push to a `land/` branch and the run on `main` after it both finish with no attempt started by hand: checks 1 and 3.
- The next release publishes from that run: check 4, on that release's own thread.

## Revisions

1. The first.
