# An agent releases finished fixes without merging the changelog by hand

## Request
None of Jordan's posts. The daily architecture review he ordered found it on 2026-12-26.

## Related requests
none on oneclaude's changelog

## Problem
An agent that releases oneclaude picks each finished fix from `main` onto a branch at the last version. Git stops at `CHANGELOG.md`, and the agent takes the unfinished work's entries out by hand. It happened in all three releases of 2026-12-26: 0.16.3, 0.16.4, and 0.16.5. A mistake there tells a person that their version has a change it lacks.

### Cause
1. The agent picked the fix of 0.16.5, and git stopped at `CHANGELOG.md`. Every other file applied.
2. The fix adds its entry under `Unreleased`. `main` also held the entry of the unfinished panel link there, and the branch had no such section.
3. Each fix writes its entry as it is built. That fitted when every version left from `main` with all its work. Since 2026-12-23 a version leaves from a branch of its own, and the changelog stayed as it was.

**Root cause:** the changelog is written when a fix is built, before anybody knows which version ships it.
**Also causes:** the stop in the release's last step, which `dev/changelog.mjs` patched on 2026-12-26. No other project's designs or threads name it.
**Proof:** the pick of 0.16.5's fix onto 0.16.4, run again on a copy, conflicts in `CHANGELOG.md` and in no other file. With the change, the test under Verification picks a finished fix past an unfinished one and lists the version with no conflict.
**Decided by:** oneclaude's orchestrator

## Why
A finished fix reaches people as soon as it is picked, and each version's notes say exactly what it holds.

## Goal
none

## Current state
The agent resolves the conflict, writes the version's section, and a merge script sorts `main`'s changelog afterwards.

## Solution
A fix no longer changes `CHANGELOG.md`. The commit that raises the version writes that version's section, from the commits the branch holds.

## User's perspective
The releasing agent edits the changelog once, in the commit it already makes for the version. A builder writes no entry. The person who has oneclaude installed reads the same notes as today.

## UX
none

## Architecture
```diff title="A change on its way into a version"
  a finished fix on main
-   its code, and its line under Unreleased in CHANGELOG.md
+   its code, and its commit message, which says what changed for people
  release-<version>, from the last version
    the finished fixes, picked from main
    the commit that raises the version, with the version's section
  dev/release.sh lists the version on main
-   CHANGELOG.md merged by dev/changelog.mjs
+   CHANGELOG.md merged by git, because only versions change it
```
The fault: one file held two facts with two owners, what a fix changes and what a version ships. The commit message already holds the first. The changelog keeps only the second.

1. It copies GitLab, whose changelog is written at the release from the messages of the commits it ships.
2. The release process stays GitLab Flow with release branches.
3. A release needs to know what each shipped commit changed for people. Each commit's message says it, as our commits already do.
4. Today's Architecture works around the shared section with a merge script. The section goes, and the script with it.
5. `dev/release.sh` stays the one call.

Deleted: `dev/changelog.mjs`, `.gitattributes`, the merge setting in `dev/release.sh`, and the `Unreleased` section of `CHANGELOG.md`. The panel link is the one unreleased entry on `main`, and its commit says the same.

`CONTRIBUTING.md` and `docs/releasing.md` say who writes the changelog, and when. Nothing refuses a fix that writes in it.

## The release process, `dev`
### Capabilities
none, because it is how a version reaches people
### Precedent
GitLab Flow with release branches, and GitLab's changelog. Deviation: GitLab takes each entry from the title of a commit marked with a `Changelog` line. Here the agent writes the entry from the whole message, because Claude Code shows it to the people who use oneclaude, and one version holds a few commits, not hundreds.
### API
- `dev/release.sh` releases the version of its branch and lists it on `main`

No change.
### Depends on
```diff
 - `cmod publish`, which takes the release notes from the version's section
-- git's merge drivers
```

## Related work
Decisions: none
Designs:
- [release-branches](../release-branches/design.md): made a version leave from its own branch. This finishes it for the changelog.
- [changelog-on-main](../changelog-on-main/design.md): added the merge script. This replaces it.

Other projects: none

## Overlaps
What a fix changes for people stood in its commit message and in the changelog. The commit message owns it until a version ships it.

## Verification
1. `bun test dev/release.test.ts`: `main` holds an unfinished feature and a finished fix. The fix is picked onto a release branch, and the script lists the version on `main`, twice, with no conflict. The changelog names only the fix.
2. The next release: each pick applies with no edit to `CHANGELOG.md`.
3. `make -C cli -j2 check` passes.

## Done when
- A finished fix is picked past unfinished work, and its version is listed on `main`, with no conflict and no edit by hand: check 1.

## Revisions
1. The first.
