# A project's Overview counts the tokens of an agent that works in a subfolder

## Request
None of Jordan's posts. cmod-web-ui's orchestrator reported a Capability Jordan has and lost, on 2026-12-24: "A person opens a project's Overview: agents running, tokens per minute and per hour". The Architecture section restores it.

## Related requests
> in that dashboard we want to track our stats similar to how the php# session is tracking them - time/tokens per commit and task, token usage per minute/hour

## Problem
Jordan opens a project's Overview to see what its agents spend. cmod-web-ui's showed 0 tokens for today while its agent worked. Every request of that agent since 2026-12-20 22:29 counts under a project named `cli`.

On 2026-12-24 until 21:20Z, `cli` held 592M tokens and `src` 494M, out of about 16,000M. Neither is a project.

### Cause
A session record's `project` is `sessions.current.project`, the folder Claude Code started in or the last `/cd` took it to. The proxy's plugin names the project after that folder's last part. The agent of cmod-web-ui was started in `cmod-web-ui/cli`, so its project is `cli`, and the Overview's filter for `/Users/jordan/Developer/cmod-web-ui` matches none of its requests.

With it taken away: the test under Verification sends `/Users/turing/cmod` for a session in `/Users/turing/cmod/cli`, and passes.
With it back: the same test receives `/Users/turing/cmod/cli`, and fails.

## Why
Jordan reads one project's spend in one place, wherever in the project its agents work.

## Goal
none

## Current state
A project is the folder a session runs in. An agent started in a subfolder counts under that subfolder's name.

## Solution
The record names the checkout the session's folder is in. A folder outside any checkout counts as itself, as today.

## User's perspective
An agent in `cmod-web-ui/cli` counts in cmod-web-ui. A worktree still counts under its own folder, which the Overviews add up. Requests already logged keep the name they were counted under.

## UX
No screen changes. In the Usage table by project, new requests from a subfolder add to their project's row in place of a row of their own.

## Architecture
```
Claude Code session: its folder, cmod-web-ui/cli
└── the mod's record  + asks Git for the checkout, cmod-web-ui
    └── the proxy's plugin: labels each request with the record's project
        └── oneclaude/Pool usage({ project }): the Overviews
```
The fault: the record took the folder a session starts in for its project. The mod is the one part on the session's own computer, so it alone can ask Git.

`git rev-parse --show-toplevel` runs once for each folder the session starts in or moves to with `/cd`, beside the reads the record already waits on. It took 21 ms on the Mac. A `cd` in a command runs nothing.

1. It copies Envoy, as before. What the record holds is worked out with the same Git call cmod uses for a session's `root`.
2. The Precedent of `src` still holds.
3. The work needs one fact, the checkout of a session. Git holds it.
4. Today's Architecture supports that.
5. No call is added.

Rejected: cmod's own `root` of a session. The version of `@cmodjs/core` oneclaude pins, 20.21.9, does not have it, and `cmod serve` fills it in later than the first record goes out.

## The oneclaude mod, `src`
### Capabilities
- A mod author can filter the requests and responses of a session.
- A mod author can see which of a session's filters are saved, and which the proxy took.
### Precedent
Envoy, as `src/Precedent.md` says. No new deviation.
### API
- `addFilter` and `removeFilter`
- `oneclaude/Filters`: `state()` and `Change`

No change.
### Depends on
- cmod
- The plugin in the proxy
- Git, only to name the checkout

## Related work
Decisions: none
Designs: none

## Overlaps
none

## Plan
1. The record names the checkout, with its test and the docs.

## Verification
1. `bun test tests/sessions.test.ts`: a session in a checkout's subfolder sends the checkout, and one outside any checkout sends its folder.
2. `make -C cli -j2 check` passes.
3. A session on the dev proxy started in a subfolder of a checkout: its record in `.target/dev` names the checkout.

## Done when
- A session started in a subfolder counts under its checkout: checks 1 and 3.

## Revisions
1. The first.
