# A released version reaches people also when `main` holds work it leaves out

## Request
None of Jordan's posts. oneclaude's orchestrator hit it in the release of 0.16.3 on 2026-12-26.

## Related requests
none

## Problem
A person who has oneclaude installed gets a new version once `main` lists it. The release of 0.16.3 published its files, then stopped before `main` listed it. The orchestrator finished that step by hand. Until then, every computer kept installing 0.16.2.

### Cause
1. `dev/release.sh` picks the version's commit onto `main`, and git stopped at a conflict in `CHANGELOG.md`.
2. `main` had an `Unreleased` entry for the panel link, which 0.16.3 leaves out. The version's commit writes its section on the same lines.

**Root cause:** the release scripts merge the changelog as lines of text, while a release branch is there to leave out some of what `main` lists.
**Also causes:** nothing else anybody met, in the designs of oneclaude, cmod, cmod-claude-code, totalrecall, and anyhost.
**Proof:** the script's last step, run in a small repository with an unfinished entry on `main`, conflicts with today's script and passes with the change.
**Decided by:** oneclaude's orchestrator

## Why
A published version reaches every computer without somebody finishing the release.

## Goal
none

## Current state
A release that leaves out a listed change stops after the publish, with the conflict open.

## Solution
While the script lists a version, git merges `CHANGELOG.md` by its sections. The version's section goes under `Unreleased`, and the entries it ships leave `Unreleased`.

## User's perspective
`cmod update oneclaude` finds each new version as soon as its release ends.

## UX
none

## Architecture
```
dev/release.sh
├── cmod publish .
└── picks the version's commits onto main
    ├── every other file     git merges it as text
    └── CHANGELOG.md         dev/changelog.mjs merges it by section   <- new
.gitattributes               names that merge for CHANGELOG.md        <- new
```
The fault: a text merge can't tell whose section a line belongs to. Git's built-in `union` merge does not fix it. It joins the two sides line by line, so an unfinished entry can move into the released section.

The script sets the merge for its own git calls only. Every other merge of `CHANGELOG.md` stays git's own.

1. It copies one system, git's merge drivers, for one file.
2. The release process stays GitLab Flow with release branches.
3. A release needs the version's section and `main`'s other entries. Each is stored once.
4. Today's Architecture supports that, because git lets a repository name the merge of a file.
5. `dev/release.sh` stays the one call.

## The release process, `dev`
### Capabilities
none, because it is how a version reaches people
### Precedent
GitLab Flow with release branches. No deviation is added.
### API
- `dev/release.sh` releases the version of its branch and lists it on `main`

No change.
### Depends on
- `cmod publish`
- git's merge drivers

## Related work
Decisions: none
Designs: [release-branches](../release-branches/design.md), whose last step this corrects
Other projects: none

## Overlaps
none

## Verification
1. `bun test dev/release.test.ts` runs the whole script twice on a repository whose `main` lists an unfinished feature, an unfinished fix, and the shipped fix.
2. The version commit of 0.16.3 picked onto the `main` of that day gives the same `CHANGELOG.md` as the one finished by hand.

## Done when
- The script lists a version on `main` with no conflict, and unfinished entries stay under `Unreleased`: check 1.

## Revisions
1. The first.
