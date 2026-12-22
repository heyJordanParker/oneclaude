# oneclaude's CI runs on GitHub's Intel Mac runner, and starts again when GitHub loses the Mac

Thread: #th_dbb72yrmand3. System work, with no change to a Capability, the UX, or the money. It raises no version.

## Problem

oneclaude's orchestrator puts a fix on `main` only after its CI run passes, and the run on `main` publishes the version. The one CI job asks for `macos-latest`, an arm64 Mac. On 2026-12-22 GitHub gave that job no runner within 15 minutes in the first four attempts for 0.15.1, and in the run on `main` that followed. 0.15.1 waited from 17:06Z to 18:23Z for one green run, then was published by hand from a Mac.

**The cause: the job waits for the one kind of Mac GitHub ran out of.** The same day, GitHub's Intel Mac runner started within a minute, four times out of four.

**GitHub also loses a Mac halfway through a job.** It lost two Intel Macs in the trials for this design:

| | [Run 51132661843](https://github.com/heyJordanParker/oneclaude/actions/runs/51132661843) | [Run 51152808730](https://github.com/heyJordanParker/oneclaude/actions/runs/51152808730), machine `publish-2` |
| --- | --- | --- |
| Where it stopped | the release build, from 18:17Z to the 30 minute limit | the repeated release build, from 19:47Z to 20:32Z |
| GitHub's error | exceeded the maximum execution time of 30m0s | The hosted runner lost communication with the server |
| Its log | never uploaded | never uploaded |

The second run repeated the release build with empty caches on five Intel Macs, to find what stopped the first. A script on each Mac was to end a build after 8 minutes and print what every process did. On `publish-2` it printed nothing and the job did not end, so the Mac was gone and not only the build. The other four Macs finished all 27 builds, each in 200 to 385 seconds.

The first run left the same trace, a job that outlived its work and no log. A run stopped by hand on a live Mac, [51129150825](https://github.com/heyJordanParker/oneclaude/actions/runs/51129150825), kept its log. GitHub's users report the same loss on `macos-26` Intel Macs, at random points of a build, in [runner-images issue 13882](https://github.com/actions/runner-images/issues/13882). Why GitHub's Mac dies is not known. Our build finished 27 times out of 28. **So CI has to survive it.**

## .github/workflows

### Capabilities

none. It is how a finished version reaches the people who use it, and no user sees it.

### Precedent

- **The runner:** GitHub Actions' standard hosted runners, as today. The job names one from GitHub's own list, `macos-26-intel`.
- **Starting again:** Databricks' [rerun-lost-runner.yml](https://github.com/databricks/cli/blob/main/.github/workflows/rerun-lost-runner.yml), in its CLI's repository since 2026-12-16. It reads GitHub's error on each failed job, and reruns them only when every one lost its runner.

Deviations from Databricks' file:

- It also reruns a job that got no runner, and one that ran out of time and left no log. We hit both on 2026-12-22.
- It reruns twice, not once. The arm64 job got no runner four times in a row.

### API changes

none. The same pushes start it, and `main` publishes a new version as before.

### Depends on

GitHub's hosted runners and its error texts, `cli/Makefile`, and `cmod publish`, as today. New: the action `mlugg/setup-zig`, in place of Homebrew's zig.

## Overlaps

none

## UX changes

none

## Architecture

1. It copies GitHub's hosted runners, and Databricks' workflow for the runners GitHub loses.
2. Both Precedents hold for the whole of CI.
3. The work needs one Mac, because the macOS plugin builds with Apple's clang. `cli/Makefile` builds all four machines from any one Mac, so the Mac's own processor does not matter.
4. Today's Architecture supports that. Only the runner's name ties the job to arm64.

Five changes in `.github/workflows/ci.yml`:

```diff
-    runs-on: macos-latest
+    runs-on: macos-26-intel
-    timeout-minutes: 30
+    timeout-minutes: 20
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

```diff
-          tag="v${{ steps.version.outputs.version }}"
+          tag="oneclaude--v${{ steps.version.outputs.version }}"
```

And one new file, `.github/workflows/rerun-lost-runner.yml`:

```yaml
name: Rerun lost runners

on:
  workflow_run:
    workflows: [CI]
    types: [completed]

jobs:
  rerun:
    if: >-
      github.event.workflow_run.event == 'push' &&
      github.event.workflow_run.conclusion != 'success' &&
      github.event.workflow_run.run_attempt < 3
    runs-on: ubuntu-latest
    permissions: { actions: write, checks: read }
    steps:
      - name: Start the job again if GitHub lost its runner
        env:
          GH_TOKEN: ${{ github.token }}
          RUN: ${{ github.event.workflow_run.id }}
          ATTEMPT: ${{ github.event.workflow_run.run_attempt }}
        run: |
          api="repos/$GITHUB_REPOSITORY"
          failed=$(gh api "$api/actions/runs/$RUN/attempts/$ATTEMPT/jobs" --jq '.jobs[]
            | select(.conclusion | IN("success", "skipped", "neutral") | not)
            | "\(.id) \([.steps[]? | select(.conclusion == "failure")] | length)"')
          [ -n "$failed" ] || { echo "No job failed."; exit 0; }
          while read -r job failed_steps; do
            [ "$failed_steps" = 0 ] || { echo "A step of job $job failed."; exit 0; }
            why=$(gh api "$api/check-runs/$job/annotations" --jq '.[].message')
            case $why in
              *"lost communication with the server"* | *"not acquired by Runner"*) ;;
              *"exceeded the maximum execution time"*)
                # A lost Mac uploads no log. A test that hangs on a live one does.
                if gh api "$api/actions/jobs/$job/logs" > /dev/null 2>&1; then
                  echo "Job $job ran out of time on a live runner."; exit 0
                fi ;;
              *) echo "Job $job did not lose its runner."; exit 0 ;;
            esac
          done <<< "$failed"
          gh run rerun "$RUN" --failed --repo "$GITHUB_REPOSITORY"
```

- **A lost Mac costs the 20 minute limit and the few minutes GitHub takes to end the job, then the job starts again.** A whole run takes about 9 minutes, and the slowest release build added 3 to that.
- **A failed test is never run again.** The workflow stops when any step failed, when a person cancelled the run, or when a job ran out of time on a live Mac.
- **A release cut halfway is finished by the next attempt.** `cmod publish` pushes the tag `v<version>` first, and `oneclaude--v<version>` with the `release` branch once the release has its files. Only the branch with `marketplace.json` follows. The job looks for the first today, so it would call a half-made release done. It will look for the second. `cmod publish` accepts a release that exists and uploads its files again.
- **zig comes from the action.** Homebrew has no built zig for an Intel Mac and compiles LLVM instead, which passed 15 minutes unfinished. The action is pinned to a commit, because the job's token can write to the repository.
- **zig's cache moves out of the checkout.** The action puts it there, and `cmod publish` refuses it as prebuilt binaries.

What it costs:

- **CI's Go tests run on Intel.** The orchestrator still runs them on an arm64 Mac before each push.
- **GitHub ends its Intel Macs in 2027.** It deprecates its macOS 15 images on 2027-08-02 and retires them on 2027-11-29, and names no date for `macos-26-intel`. The job then needs another runner name.

Rejected:

- Both runners, first one wins: GitHub Actions has no such choice, so it needs two jobs and a lock on the release.
- A Linux runner: Apple's clang and SDK do not run there.
- A larger or self-hosted Mac: money, or upkeep.
- Only starting the arm64 job again: it got no Mac four times in a row.
- A retry inside the job: it runs on the Mac that is lost.

## Verification

1. A push to `land/th_dbb72yrmand3` with the new `ci.yml` and a release build that publishes nothing passes every step. [Run 51144623324](https://github.com/heyJordanParker/oneclaude/actions/runs/51144623324) did, in 9 minutes, with all four programs built.
2. The `oneclaude-darwin-arm64` that the Intel Mac built runs on an arm64 Mac. Done on [run 51147130450](https://github.com/heyJordanParker/oneclaude/actions/runs/51147130450)'s program: `--version` prints 0.15.1, and `codesign -v` accepts it.
3. The new workflow's script, with its last line only printing, decides right on 13 real attempts. Done: it reruns the 5 that got no runner and the 2 that lost theirs, and leaves the 2 cancelled by hand, the 3 with a failed step, and the 1 that passed.
4. After the push to `main`, its run starts without a wait and passes. It publishes nothing, because the version is released already.
5. On a `land/` branch, a step ends the runner's own process on attempts 1 and 2. The new workflow starts attempts 2 and 3 with nobody touching it, and attempt 3 passes. A second branch with a failing test gets no second attempt.
6. The next version's run on `main` publishes it, and `gh release view` lists its files.

## Done when

- A push to a `land/` branch and the run on `main` after it both finish with no attempt started by hand, also when GitHub loses the Mac: checks 4 and 5.
- The next release publishes from that run: check 6, on that release's own thread.

## Revisions

1. The first.
2. Names what stopped run 51132661843: GitHub lost the Mac. Adds the workflow that starts such a job again, the 20 minute limit, and the tag a finished release has. Corrects GitHub's 2027 dates.
3. Rewords one sentence. Accepted. The build corrected two facts: what a lost Mac costs, and which push comes last.
