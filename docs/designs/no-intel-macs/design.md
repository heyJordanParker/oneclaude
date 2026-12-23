# oneclaude sets up no proxy on an Intel Mac

Thread: #th_dqlxl7kltcm2.

## Problem

A person who installs oneclaude on a Mac with an Intel processor gets a proxy that crashes when it loads the plugin. Claude Code sends its requests to that proxy, so Claude Code stops too. The installation guide promises that this works. Nobody has reported it, and how many people have such a Mac is unknown. The 0.15.2 program for Intel Macs was downloaded once.

Jordan already decided about these Macs:

> macOS (arm64 and Intel)
> I don't care about intel macs
> <cite>Jordan, in chat, 2026-10-14</cite>

The first line is an agent's proposal, and the second is his answer. So nothing is built to make the proxy run there. The install refuses, and the guides stop promising it.

### Cause

The proxy and the plugin are both Go programs in one process. On an Intel Mac, Go keeps its current goroutine in one fixed slot of each thread, so each program overwrites the other's: [golang/go#38692](https://github.com/golang/go/issues/38692), open since 2020.

With the plugin on an Intel build: [the CI run on GitHub's Intel Mac](https://github.com/heyJordanParker/oneclaude/actions/runs/51335352974) failed every proxy test with `fatal error: index out of range` in `main._Cfunc_store_host_api`. The Intel builds of both, run by hand on an Apple silicon Mac, crash the same way.
Without it: the arm64 and Linux builds of the same code pass the same tests.

## cli

### Capabilities

none. The install keeps every other machine.

### Precedent

none changes

### API changes

none. `oneclaude install`, `oneclaude remove`, and `oneclaude serve` keep their arguments. On an Intel Mac, `oneclaude install` exits 1 with the text under "UX changes", unless Claude Code uses a proxy on another machine.

### Depends on

nothing new

## Overlaps

none

## UX changes

A person on an Intel Mac reads this in the terminal or in the setup's toast, in place of a setup that ends in a crash:

```text
oneclaude can't run its proxy on a Mac with an Intel processor. Run oneclaude on another
machine, and set ANTHROPIC_BASE_URL to the proxy there.
```

The requirements in `README.md` and `docs/installation.md` say "macOS 13 or later on Apple silicon, or Linux with systemd on arm64 or x64". The section "A proxy on another machine" says that an Intel Mac can use one.

## Architecture

1. It adds one refusal at the start of the install, so it copies no system and adds no part.
2. The Precedents hold.
3. The work needs one fact: which machine the program runs on. Go gives it.
4. Today's code supports it. The install already reads the system from one variable that tests set, and reads the processor the same way after this.
5. No call changes.

The refusal comes before the install deletes, downloads, or writes anything. `oneclaude remove` still works there, so a person who has the crashing plugin can take it out.

A release keeps its program for Intel Macs, because [Decision 0006](../../architecture/decisions/0006-the-proxy-can-run-on-another-machine.md) holds for them: with the proxy on another machine, the program loads no plugin, and it works. CI keeps running on GitHub's Intel Mac, which is what tests that program.

No test, page, or command gets slower.

The Decision it adds, `docs/architecture/decisions/0009-no-proxy-on-an-intel-mac.md`:

```markdown
# oneclaude runs no proxy on an Intel Mac

Go can't load a Go plugin into a Go program on an Intel Mac, so the proxy crashes there.
Jordan doesn't care about Intel Macs. So the install refuses to set up a proxy on one, and
an Intel Mac can use a proxy on another machine.

Rejected: a plugin in another language, or in a process of its own, only for these Macs.
```

## Verification

1. A test runs the install as on an Intel Mac, with a proxy config present and an old file in the data folder. It returns the text above, and the config, the plugin folder, and the data folder stay as they were. It fails before the change.
2. A test runs the install as on an Intel Mac with the proxy on another machine, and it finishes. A third runs `remove` there, and the plugin is out of the config.
3. The Intel program built by `make -C cli dist MACHINES=darwin-x64` runs on this Mac through Rosetta, in an empty home. `install` exits 1 with the text, and the home stays empty.
4. `make -C cli -j2 check` passes, and so does CI, which runs on an Intel Mac.

## Done when

- `oneclaude install` on an Intel Mac refuses before it changes anything, and says why: checks 1 and 3.
- An Intel Mac that uses a proxy on another machine keeps working: check 2.
- The README and the installation guide promise no proxy on an Intel Mac, and the Decision stands in `docs/architecture/decisions`.

## Revisions

1. The first.
