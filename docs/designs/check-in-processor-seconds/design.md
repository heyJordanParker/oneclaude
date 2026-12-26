# oneclaude's check ends with its processor seconds

## Request
> I want to time everything in processor seconds, not clock seconds. In all proejcts.
> <cite>Jordan, 2026-12-26</cite>

- **"processor seconds":** the time programs ran on a core, added over all cores. The shared `/benchmark` counts it as `user` plus `sys`. The check prints that sum.
- **"not clock seconds":** the check prints no clock time of its own, because that number grows with every other program on the computer.
- **"everything", "in all projects":** oneclaude times one thing, its check. The other projects time theirs.

## Related requests
> TESTS TAKE LESS THAN 2 F*CKING MINUTES
> <cite>Jordan, 2026-12-23</cite>

[fast-suite](../fast-suite/design.md) met it with a limit of 90 seconds.

## Problem
An agent runs `make -C cli -j2 check` before each push, and the command prints no time. The agent times it from outside, by the clock. One run on 2026-12-26 took 151 clock seconds and 26 processor seconds. The clock number says the suite is slow, the other says it is not, and only the clock number was reported.

### Cause
1. An agent reports the suite's time, and it changes from 43 to 151 seconds with the same code.
2. The suite's design set its limit as 90 seconds with no word on which second, and the check prints none.

**Root cause:** oneclaude measures its suite with the clock, because the limit it copied from the shared instructions named no unit.
**Also causes:** the same in every project, which the shared instructions now settle.
**Proof:** `time` around that run: 16.7 user, 9.6 system, 2:30.8 total.
**Decided by:** oneclaude's orchestrator, on the unit the shared instructions name

## Why
A slower suite shows in the number at once, and a busy Mac does not.

## Goal
none

## Current state
The check ends with the last line of whichever half finishes last.

## Solution
The check ends with one line for each half: its name and its processor seconds.

## User's perspective
An agent reads the suite's work from the run it already made. Every test still runs, and Go still prints the time of each package.

## UX
none. Only agents and contributors run this command.

## Architecture
```
make -C cli -j2 check
├── make test         bash's `time` counts it   <- new
├── make mod-check    bash's `time` counts it   <- new
└── prints both sums, once both passed          <- new
.target/time-<half>   each half's last count    <- new
```
The fault: the check left its time to whoever ran it.

A half that fails still fails the check, and then no time is printed.

**What it costs:** nothing that can be measured. `time` reads what the system already counted.

**The two counts were checked** against a program that looks at every process twice a second. It found no work that `time` lost: 5.7 against 7.3 for Go's tests, and 4.1 against 5.7 for the mod's check. The difference is that program's own work.

**Waits stand outside the number.** The largest one is the dev session's test, which waits up to 3 seconds for Claude Code to quit. An agent finds any other as `/benchmark` says. The dev session runs under its own tmux server, so `time` misses its work, under 0.1 seconds.

1. It copies one system, the shell's `time`, which `/benchmark` uses too.
2. No Module's Precedent changes.
3. It needs one fact per half, its processor seconds, which the system counts.
4. Today's Architecture supports that.
5. `make -C cli -j2 check` stays the one call.

## The check, `cli/Makefile`
### Capabilities
none
### Precedent
none of its own. It is a Makefile.
### API
- `make -C cli -j2 check` runs every test and check, <ins>and ends with the processor seconds of each half</ins>
- `make -C cli test` runs Go's tests
- `make -C cli mod-check` checks the mod
### Depends on
- cmod, Go, and bash

## Related work
Decisions: none here. dotfiles' `0021-work-is-timed-in-processor-seconds.md` sets the unit.
Designs: [fast-suite](../fast-suite/design.md), whose command this extends
Other projects: none

## Overlaps
none

## Verification
1. `make -C cli -j2 check` passes, and its last two lines are the two sums.
2. A run with a failing test exits with an error.
3. CI prints the same two lines on Linux.

## Done when
- `make -C cli -j2 check | tail -2` shows the processor seconds of `make test` and of `make mod-check`.

## Revisions
1. The first.
