# A finished fix of oneclaude goes out while other pushed work is still being checked

Thread: #th_bizre3b633vq. System work, with no change to a Capability, the UX, or the money. It raises no version.

## Problem

oneclaude's orchestrator releases every fix the people who run oneclaude get. GitHub publishes only what is pushed to `main`, and builders push there before their work is checked. So each version either ships unchecked work or holds back every finished fix.

The check that refuses a version with unfinished work stays off for oneclaude until a finished fix can go out alone.

Source: the accepted design of #th_7wrxokhn4x22, "A finished fix goes out from its own release branch".

**The cause: `main` is both where work collects and what the release is built from.**

## .github/workflows

### Capabilities

none. It is how a finished version reaches the people who use it, and no user sees it.

### Precedent

GitLab Flow with release branches: a branch starts at the last version, and finished commits are picked onto it from the development branch. totalrecall released 0.12.1 this way.

Deviation: none. A script picks the version back to `main`, which totalrecall's orchestrator does by hand.

### API changes

```diff
- A push to `main` that raises the version releases it.
+ A push to `release-<version>` releases that version, and brings it to `main`.
+ A push to `main` never releases.
```

### Depends on

`cmod publish`, as today. It already publishes from any branch.

## Overlaps

none. The rulebook decides whether a version may go out. This workflow only sends it.

## UX changes

none

## Architecture

1. It copies GitLab Flow's release branches, and nothing else.
2. The Precedent holds for the whole project. `main` is the development branch, `release` the production branch, and `release-<version>` holds one version.
3. A release needs two facts: the last version, which is a tag, and the finished commits, which the branch holds.
4. Today's Architecture does not support that, because the release is built from `main`. This changes it there.

**One way to release.** `main` stops releasing, so no push to it can ship unfinished work. A release with nothing unfinished on `main` uses a release branch too. CI and a Mac both release by running one new script, `dev/release.sh`, on the version's branch. Three of the last five versions went out from a Mac, and `cmod publish` alone would leave their `marketplace.json` on the release branch, where Claude Code never reads it.

**`dev/release.sh`** does what the release needs, in this order:

1. It stops unless the branch is `release-<version>` for the version in `plugin.json`.
2. It runs `cmod publish .`, or skips it when the tag `oneclaude--v<version>` says the release has its files.
3. It lists the version on `main`:

```bash
last=$(git describe --tags --abbrev=0 --match 'v*' --exclude "v$version" "v$version")
git fetch --quiet origin main
git checkout --quiet --detach FETCH_HEAD
git cherry-pick --empty=drop $(git rev-list --reverse "$last..v$version" -- .claude-plugin)
git push origin HEAD:main || { git fetch --quiet origin main && git rebase FETCH_HEAD && git push origin HEAD:main; }
```

That picks two commits: the one that raised the version and the one that changed `marketplace.json`, which Claude Code reads on `main` to find the newest version. It works on no branch, because on a Mac `main` is checked out in the root folder. A second run reads the commits from the version's tag and drops what `main` already has. So a Mac also finishes a release CI left half done.

**`.github/workflows/ci.yml`** also runs on `release-*`. Its release step runs `dev/release.sh`, and only on the branch named for the version in `plugin.json`, so a push before the version commit is only tested.

**Why GitHub lets CI tag and release this commit.** GitHub refuses the workflow token a commit that holds a workflow file, unless a branch holds the same file with the same content. PHP# and cmod released a commit that lay below a workflow change on their one branch, so no branch still held its files. A release branch holds the released commit's workflows at its own tip, whatever `main` holds. So the branch stays on GitHub until CI has released, and `docs/releasing.md` says so. Check 2 ran both cases.

A workflow change pushed to the release branch during its own run makes GitHub refuse that run's tag. The tag is the first thing `cmod publish` pushes, so nothing is out yet. The run of the newer push waits for that one to end, because both are in one concurrency group, and then releases the version from the branch's newest commit.

**What stops it.** A commit on `main` that raises the version itself makes the pick conflict. Then the run fails with the version published and `main` still listing the last one. So `docs/releasing.md` and `CLAUDE.md` say that no commit on `main` raises the version.

**The first release branch** starts at 0.15.1, whose workflow knows only `main`. GitHub runs the branch's own workflow, so the workflow commits and `dev/release.sh` are picked onto it too. They are finished work, and the released mod leaves both folders out.

**Docs in the same commit:** `docs/releasing.md`, the release fact in `.claude/CLAUDE.md`, and the one in the orchestrator's agent file.

**Undo:** `git revert` of the one commit. `main` then releases again.

## Verification

1. On GitHub, with a stand-in for `main` that holds an unfinished commit and a changed workflow, a branch cut at 0.15.1 with one finished fix. Only the publish is replaced, by a commit and a tag. Passed: [run 51195120169](https://github.com/heyJordanParker/oneclaude/actions/runs/51195120169). The tag held the fix and not the unfinished commit, and both version commits reached the stand-in. Its second attempt dropped both picks and pushed nothing.
2. On GitHub, the tag and the release `cmod publish` makes, with the workflow token. Passed: [run 51199404457](https://github.com/heyJordanParker/oneclaude/actions/runs/51199404457).
   - A commit whose workflows differ from `main`'s, at the tip of its branch: the tag was pushed, and `gh release create` published a release with its file.
   - A commit below a workflow change on the same branch: the tag was refused with cmod's error, and a draft release on it with PHP#'s HTTP 403.
3. From this Mac, `dev/release.sh` against a local copy of the repository, with `main` checked out in another folder, an unfinished commit on it, and a stand-in for `cmod publish`. Passed: `main` listed 0.15.2, the tag held the fix and not the unfinished commit, a second run published and pushed nothing, and a run on `main` was refused.
4. The release after it, cut at the first one's tag. Passed on this Mac: `git describe` found the first one, and only the two new version commits were picked.
5. `make -C cli test` and `cmod check .` pass, and the push to `main` runs with no release step.
6. The next finished fix goes out from `release-<version>` while `main` holds an unfinished commit. `gh release view` lists its files, the tag does not hold that commit, and `marketplace.json` on `main` names the version.

## Done when

- A finished fix of oneclaude is published from a `release-<version>` branch while `main` holds an unfinished commit, and that commit is not in the version: check 6.
- A push to `main` releases nothing: check 5.

## Revisions

1. The first.
2. A release from a Mac lists its version on `main` too, through one script CI also runs. The design says why GitHub takes this tag and release, and check 2 shows it.
