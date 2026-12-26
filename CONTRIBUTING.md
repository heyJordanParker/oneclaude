# Contributing

## Layout

```text
oneclaude/
├── cli/                     the oneclaude program and the routing plugin, in Go
│   ├── main.go              the plugin's C boundary, the library CLIProxyAPI loads
│   ├── internal/            routing, limits, usage, the status, and the dashboard
│   ├── cmd/oneclaude/       the program cmod runs to install and remove the plugin
│   ├── cmd/fakeanthropic/   a stand-in for Anthropic that the dev proxy talks to
│   └── Makefile             build, dist, test, and vet
├── src/                     the Claude Code mod: the line under the prompt and the Accounts tab
├── hooks/                   registers the mod with Claude Code
├── setup/                   the install and uninstall steps cmod runs
├── tests/                   the mod's tests
├── dev/config.yaml          the dev proxy's config
├── dev/session.ts           starts a Claude Code session against the dev proxy
└── docs/                    the documentation
```

## What you need

- macOS on Apple silicon, with the Xcode command line tools for cgo
- [Go](https://go.dev) 1.25 or later: `brew install go`
- [zig](https://ziglang.org), which builds the routing plugin for Linux: `brew install zig`
- [Bun](https://bun.sh) 1.2 or later
- [Claude Code](https://code.claude.com), and cmod: `npm install -g @cmodjs/cli`

## Run oneclaude from a checkout

```bash
git clone https://github.com/heyJordanParker/oneclaude
cd oneclaude
bun install
cmod link .
```

`cmod link .` builds the `oneclaude` program for this machine with `make dist` in `cli/`, links it into cmod's programs folder and `~/.local/bin`, loads the checkout as the oneclaude mod in every new Claude Code session, and runs the install step against the proxy Claude Code talks to. To try a change, raise `version` in `.claude-plugin/plugin.json` and `pluginVersion` in `cli/main.go` together, then run `cmod link .` again. The proxy loads the new plugin with no dropped reply. A version already in place is never overwritten, because the proxy may have it loaded.

`cmod unlink .` stops loading the checkout and runs the uninstall step, as a removal does: oneclaude leaves the proxy, and Claude Code talks to Anthropic directly again.

## Run the gate

Every change passes one command, from the repository root. It needs `cliproxyapi` on your `PATH`, which `brew install cliproxyapi` installs:

```bash
make -C cli -j2 check
```

It runs these two at once:

- `make -C cli test` builds the routing plugin, copies it into `cli/cmd/oneclaude/` where the program embeds it, and runs every Go test with the race detector. The routing tests start a CLIProxyAPI and a stand-in for Anthropic of their own, on free ports and in a temporary folder, and no request leaves your computer. A bare `go test ./...` fails until that copy exists.
- `cmod check .` checks the mod's layout, steps, and imports, validates it with Claude Code, type-checks and lints it, and runs `bun test`. It has Claude Code write `.claude-plugin/types/`, which git ignores, when it is missing.

It ends with the processor seconds of each, added over all cores. That number changes with the code and not with what else your computer runs, so it is the one to compare. It leaves out the time a test waits.

## Test against a dev proxy

The dev proxy is a second CLIProxyAPI on port 8318, which talks to a stand-in for Anthropic on port 8319, so a session you watch never spends a real account. Run each command from the repository root, in its own terminal:

```bash
make -C cli build
mkdir -p .target/dev/plugins/darwin/arm64
cp .target/dist/darwin-arm64/oneclaude-v*.dylib .target/dev/plugins/darwin/arm64/
go run -C cli ./cmd/fakeanthropic
MANAGEMENT_PASSWORD=dev CLAUDE_CONFIG_DIR=.target/dev/home/.claude "$(brew --prefix)/opt/cliproxyapi/bin/cliproxyapi" -config dev/config.yaml
```

`dev/config.yaml` names its folders relative to the repository root, so the proxy runs from there. `CLAUDE_CONFIG_DIR` points the plugin at the dev home's Claude Code, so it never reads your transcripts or your Claude login. It keeps its logins in `.target/dev/auth`, and downloads its control panel into `dev/static/`, which git ignores.

To watch the mod against the dev proxy, start a Claude Code session with `bun dev/session.ts <name>`, and attach with `tmux -L oneclaude-dev attach -t <name>`. Every such session shares a home of its own in `.target/dev/home`, with no Claude login and a cmod store that holds oneclaude's install record, so cmod runs no install step, which would copy your Claude login into the dev proxy. Never start a test session with your own home or cmod store.

To watch the mod against a proxy on another machine, such as the dev proxy in a Linux virtual machine, add `--pool <url>`, as in `bun dev/session.ts lan --pool http://192.168.139.20:8318`. The session then starts with no management key, so the mod's `management-key` step asks for one, as after an install whose key check failed. On macOS, a proxy at a local network address answers only while your terminal app has Local Network access, as [Installation](docs/installation.md) explains.

## Change the mod

`node_modules/@cmodjs/core/docs/` holds the cmod documentation for the installed version. Every change to what the mod shows gets a test in `tests/`, in the file of the part it changes, which draws the mod in cmod's test kit at 80 columns.

A tmux text capture drops the Nerd Font glyphs at each end of a bar, so check a bar's ends on screen, never in a capture.

## Write the changelog

Only the commit that raises the version changes `CHANGELOG.md`. A fix or a feature leaves it alone, and its commit message says what changed for people, because nobody knows yet which version ships it.

`CHANGELOG.md` follows [Keep a Changelog](https://keepachangelog.com). Its sections are the release notes, and Claude Code's update notice shows them to the people who use oneclaude, so write what changed for them, not for the code. [Releasing](docs/releasing.md) publishes a version.
