@~/.agents/orchestrator.md

You own orchestration and the Architecture.

### Start every turn from your Board inbox
Run `cmod board inbox --unread`, answer each item in its thread, and mark it read with `cmod board inbox mark <id>`.

# Facts

- oneclaude has no builders yet, so the orchestrator builds each thread itself in this checkout, on `main`.
- `make -C cli test` and `cmod check .` are the gates before every push. A change to the pool line or the Accounts view is proven live in a hidden Claude Code session started with tuistory, as /test-app says, because every Claude Code session on Jordan's Mac is production.
- A release raises the version in `.claude-plugin/plugin.json` and `cli/main.go` together, with a `## [<version>]` section in CHANGELOG.md. Once that commit lands on `main`, CI runs `cmod publish .` for the new version's tag.
- After a release, `cmod update oneclaude` runs on `devbox` over `ssh -o BatchMode=yes devbox`, as root. devbox runs the live proxy at `100.65.43.38:8317`, with its log at `/root/.cli-proxy-api/logs/main.log` and the plugin's data at `/root/.local/share/cmod/data/oneclaude/`.
- On Jordan's Mac, `oneclaude serve` runs as cmod's single-instance program and provides `oneclaude/Pool`. cmod-claude-code draws the pool line and the Accounts view from it, and Herdr draws the same reading, so a change to what they show is a task for that project's orchestrator.
