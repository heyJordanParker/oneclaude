# A release of oneclaude ships main whole

## Request
> master literally only gets complete work
> <cite>Jordan, 12-27</cite>

Only accepted work reaches `main`. The push check of the rulebook does this for every project.

> the main branch is for work we thinks is ready (we still have release verification but we shouldn't be cherry picking shit & doing complex stuff like that; this is the most basic process I gave you)
> <cite>Jordan, 12-27</cite>

"Cherry picking" is `git cherry-pick`, which copies a commit onto another branch. oneclaude's release steps do it twice: each fix onto a release branch, and the version back onto `main`. Both go. "Release verification" is the check of the version's own commit, which stays.

## Related requests
> Fine go ahead
> <cite>Jordan, 12-27, on the proposal that releases tag the development branch whole</cite>

## Problem
An agent that releases oneclaude picks each finished fix from `main` onto a branch at the last version, then a script picks the version back. In 0.16.3, 0.16.4, and 0.16.5 git stopped at the changelog, and the agent merged it by hand.

## Why
A release is one command on a branch that is ready.

## Goal
none

## Current state
`docs/releasing.md` has eight steps with a second checkout, and `dev/release.sh` runs `cmod publish` and lists the version on `main`.

## Root cause
1. An agent released 0.16.5 and had to pick its fix past an unfinished feature on `main`.
2. `docs/releasing.md` says "The branch starts at the last version and holds only finished work", because builders pushed to `main` before their proof was checked.

**Root cause:** a passing suite was the gate to the development branch, never a finished thread. The shared instructions said so, and they changed today. oneclaude's release steps still work around it.
**Also causes:** the changelog conflicts that `dev/release.sh` was changed for twice.
**Proof:** the line quoted, and the three releases.
**Decided by:** oneclaude's orchestrator.

## Solution
`cmod publish .` runs on `main`. It already pushes the branch it runs on, with the new version listed there. The release branches and `dev/release.sh` go.

## Ways
| | `cmod publish` on `main` | `dev/release.sh` without its picks | today |
|---|---|---|---|
| "we shouldn't be cherry picking" | yes | yes | no |
| "complex stuff like that" goes | yes | no | no |
| "we still have release verification" | yes | yes | yes |

The script without its picks holds one line, `cmod publish .`, so it has no use.

## User's perspective
The releasing agent raises the version on its thread's branch, brings it to `main` like any work, and runs one command. People who use oneclaude see no change.

## UX
none

## Architecture
```mermaid
flowchart TB
  t["A thread's branch, tested by CI"] -->|accepted| m["main"]
  v["The release thread's branch: version and changelog"] -->|accepted| m
  m -->|cmod publish| g["GitHub release, tags, and the release branch"]
```
The fault: a second branch kept finished work apart from unfinished work. The push check now keeps them apart before `main`.

1. It copies GitHub Flow, as the shared instructions do.
2. The Precedent of the routing plugin is untouched.
3. A release needs one fact, the commit that is ready. `main` holds it.
4. Today's Architecture works around an unready `main`. The workaround goes.
5. One call, `cmod publish .`.

Deleted: `dev/release.sh` and its test `dev/release.test.ts`. CI runs on `main` and on each thread's branch.

## The release process, `dev`
### Capabilities
none, because it is how a version reaches people
### Precedent
GitHub Flow. Deviation: no pull requests, so the review is /check-proof.
### API
```diff
- `dev/release.sh` releases the version of its branch and lists it on `main`
+ `cmod publish .` on `main` releases its version
```
### Depends on
- `cmod publish`
- the rulebook's push check

## Related work
Decisions: none
Designs:
- [release-branches](../release-branches/design.md): made a version leave from its own branch. This replaces it.
- [changelog-at-release](../changelog-at-release/design.md): only the commit that raises the version writes the changelog. This keeps it.

Other projects: the dotfiles repository keeps the push check. Its release check names `dev/release.sh` as oneclaude's release command, and that line can go.

## Overlaps
none

## Verification
1. `git grep -n "release.sh\|release-<\|cherry-pick\|land/" -- ':!docs/designs' ':!CHANGELOG.md'` finds nothing.
2. A push of this thread's branch starts a CI run, which passes.
3. `make -C cli -j2 check` passes.
4. The next version goes out with `cmod publish .` on `main`, and `marketplace.json` on `main` names it.

## Done when
- `docs/releasing.md` releases `main` whole: check 1.
- GitHub tests a thread's branch: check 2.

## Revisions
1. The first.
