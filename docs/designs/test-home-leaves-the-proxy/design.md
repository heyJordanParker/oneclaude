# A setup in a test home leaves the computer's proxy alone, and a removal takes oneclaude's block out

## Request
None of Jordan's posts. A cmod builder hit it on the Mac Studio on 2026-12-25, and cmod's orchestrator reported it: "The install then failed on `brew`, and the undo left the block there, turned off and pointing at the scratch folder." The Architecture section fixes both parts.

## Related requests
none

## Problem
Agents test mods with `cmod setup` in a scratch home. With oneclaude among the mods, its install changed `/opt/homebrew/etc/cliproxyapi.conf`, the config of the one proxy the computer has. It happened on two computers on 2026-12-25: the Mac Studio, where the builder removed the block by hand, and Jordan's MacBook, where the block still named a deleted test folder. Neither proxy was in use.

On a computer whose proxy is in use, the same setup does more: `install` moves the files of the `data-dir` it finds in the config into the test's folder. A run on a scratch config showed the request log of the first install moved into the second's folder.

### Cause
`findConfig` falls back to port 8317 and to Homebrew's config, whatever `HOME` is. `remove` sets the block's `enabled` to `false` and leaves the block.

With it taken away: `TestAnotherHomeLeavesTheComputersProxyAlone` and `TestRemoveTakesOneclaudeOutAndTurnsSeatPacerBackOn` pass.
With it back: the first finds the block in the computer's config and the plugin in its folder, and the second finds the block after the removal.

## Why
An agent can test any mod on a computer whose proxy serves running agents, and a person who removes oneclaude gets their config back.

## Goal
none

## Current state
A setup in a scratch home edits the computer's proxy. A removal leaves a block that is off.

## Solution
A home that is not the account's own reaches only a proxy it names or holds. A removal deletes oneclaude's block.

## User's perspective
Nothing changes for a person who installs oneclaude in their own home. A removal leaves no trace of it under `plugins.configs`. `--config` still sets up any proxy.

## UX
No screen changes. In a home that is not the account's own, with no proxy named, the terminal prints that oneclaude sets up no proxy, and the install succeeds.

## Architecture
```
oneclaude install, or remove
├── findConfig
│   ├── the proxy ANTHROPIC_BASE_URL names
│   ├── port 8317, Homebrew's config   <- only in the account's own home
│   └── ~/.cli-proxy-api/config.yaml
├── installProxy                       <- only in the account's own home
└── apply: adds the block, or deletes it   <- turned it off before
```
The fault: the home decides where oneclaude keeps its files, and nothing tied the proxy to the same home. The account's own home is the one the system's user record names, so a changed `HOME` shows.

The proxy unloads the plugin once its block is gone. On a CLIProxyAPI in a scratch folder, `/v0/management/plugins` listed oneclaude before the removal and nothing after it, and the proxy kept answering.

1. It takes nothing from a second system. It adds one check to the way the install finds the proxy.
2. The Module has no change of Precedent.
3. The work needs one fact, whether the home is the account's. The system's user record holds it.
4. Today's Architecture supports that.
5. No call is added.

`plugins.enabled` stays on after a removal. Another plugin added since may need it, and with no plugin it does nothing.

## The oneclaude program, `cli/cmd/oneclaude`
### Capabilities
- A person can install oneclaude with one command.
- A person can keep the CLIProxyAPI they already run.
- A person can remove oneclaude and get back the setup they had.
- A person can choose which proxy oneclaude goes into.

No line changes. The third becomes true for the proxy config.
### Precedent
none changed
### API
- `oneclaude install [--config <file>] [--data <folder>]`
- `oneclaude remove [--config <file>] [--data <folder>]`
- `oneclaude serve`
- `oneclaude --version`

No change.
### Depends on
- CLIProxyAPI
- Homebrew on macOS, systemd on Linux

## Related work
Decisions: [the install does the whole setup](../../architecture/decisions/0005-the-install-does-the-setup.md). It holds for a person's own home.
Designs: none

## Overlaps
none

## Plan
1. The home check and the removal, with their tests, the docs, and the changelog.

## Verification
1. `go test ./cmd/oneclaude` in `cli`: a setup and a removal in another home leave the computer's config byte for byte, place no plugin, and never run `brew`. A removal leaves no `oneclaude` in the config.
2. `make -C cli -j2 check` passes.
3. The built program, run in a scratch home on a Mac with a proxy config: `shasum` of `/opt/homebrew/etc/cliproxyapi.conf` is the same before and after.

## Done when
- A setup in a scratch home leaves the computer's proxy config as it was: checks 1 and 3.
- A removal takes the block out: check 1.

## Revisions
1. The first.
