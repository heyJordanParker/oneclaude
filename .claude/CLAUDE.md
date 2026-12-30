# WHY

oneclaude uses every Claude subscription account a person has together: a CLIProxyAPI plugin places each Claude Code agent on an account, and a cmod mod tells the proxy about each session. cmod-claude-code draws their combined usage under the prompt.

@../Capabilities.md
@../UX.md

# Facts

- The repository root is the cmod mod, with its `bun test` suite in `tests/`, and `cli/` is the Go plugin and the `oneclaude` program. `node_modules/@cmodjs/core/docs/` documents the `@cmodjs/core` version `package.json` pins, which can be older than the cmod that runs.
- `cmod check .` runs every check on the mod and skips `.target/`, which holds the built libraries, the release programs, and the dev proxy's state.
- The development branch is `main`, and it holds only finished threads. CI tests each push of a thread's own branch, and /build says when that branch goes to `main`.
- The production branch is `release`, the mod `cmod install` downloads. Only `cmod publish` moves it, run on a Mac from `main`, as `docs/releasing.md` says.
- `cmd/oneclaude` embeds `cli/cmd/oneclaude/plugin.lib`, which git ignores and `make -C cli test` writes, so a bare `go test ./...` fails before a build.
- The live proxy on port 8317 serves the Architect's running agents, and the agent that restarts it. Claude Code resends a reply that a restart drops, so a restart costs each agent seconds. A proxy that fails to start stops every agent, so its undo is a command that runs without one.
- The proxy loads a new plugin file only on a config reload or a restart, and deletes older versions at startup. `oneclaude install` never replaces a library already in the plugin folder, so a fix goes live only under a new version in `cli/main.go` and `.claude-plugin/plugin.json`.
- `cliproxyapi` run without `-config dev/config.yaml`, even with `--version`, loads the live config and deletes the older plugin libraries in its plugin folder.
- The proxy consults only one scheduler plugin, so Seat Pacer must be off for oneclaude to route.
- The proxy tells plugins of no credential change and hands its `auth-dir` only to provider plugins, so the plugin watches that folder itself. It lists every JSON file under `auth-dir` as a credential, so the plugin keeps its own files in its `data-dir`.
- Anthropic's refresh tokens work once, so Claude Code stays the only program that refreshes its login. A copy of that login in the proxy carries no refresh token, and the plugin never runs Claude Code, as `claude auth status` can spend the refresh token without saving the new one.
- The proxy bans an address for 30 minutes after 5 refused management keys, and checks each key with bcrypt, about 144 ms per request. So the mod sends only a saved key or one the person just typed, and oneclaude's program reads `/v0/management/auth-files` only when the plugin names a new blocks change.
- Plugin routes answer only under `/v0/management`, not the panel's `/v8/management`.
- The proxy HTML-escapes the strings of a plugin's management answers, so an error the mod shows holds no quote, ampersand, or angle bracket.
- The proxy writes Anthropic's errors without calling any plugin, so filters never see them. A response's interceptor calls share one lifecycle `RequestID`, while each upstream attempt's usage record gets a new one.
- Claude Code ends every `$.http.fetch` of a mod at 30 seconds.
- Claude Code sends a custom subagent's type as `custom` and no project, so each session's mod posts a session record that labels its requests.
- Anthropic fills accounts on the same plan at different rates, so `pace` counts each account at its own quota per dollar.
- The plugin writes `usage.json` back from memory on every save, so a hand edit to it holds only if it lands just before a new version loads.
- The Architect's sessions run the mod linked from this checkout. An edit under `src/` reaches an open session only after Reload on its `Plugins changed` toast, so open sessions can run an older mod than the proxy's plugin.
- macOS lets a process reach a local network address, such as an OrbStack machine's `192.168.139.x`, by the Local Network access of the terminal app that started its process tree, and refuses with `EHOSTUNREACH`. `/usr/bin/curl` reaches the address regardless, so curl proves nothing for oneclaude.
- `README.md` links the user documentation, the pages directly in `docs/`.

# Dev proxy

- The dev proxy is Homebrew's `cliproxyapi` run from the repository root with `-config dev/config.yaml` on port 8318, against `cli/cmd/fakeanthropic` on port 8319. Start it with `MANAGEMENT_PASSWORD=dev`, which its session records and management panel need, and `CLAUDE_CONFIG_DIR=.target/dev/home/.claude`, so its first load imports no real transcripts and follows no real login.
- `make -C cli -j2 check` runs every test of the repository. The `DevProxy` tests in it start a proxy of their own from `dev/config.yaml`, on free ports and in a temporary folder, so they never touch the dev proxy you started.
- The dev proxy's plugin calls interface filters through `.target/serve.sock` and `.target/device.json`, which are links to the same files in `~/.local/share/cmod`, because it takes the folder two above its `data-dir` as the cmod store.
- A dev Claude Code session starts only through `bun dev/session.ts <name> [mod folder] [--pool <url>] [--home <folder>]`, which gives it a home with no Claude login. launchd is shared by every `HOME`, so a dev home that loaded a cmod serve service would replace the Architect's own. `dev/session.test.ts` checks that it can't.
- `fakeanthropic` answers a request holding `throttle` with 429 and one holding `oauthrefused` with Anthropic's 403 `permission_error`.
- A `claude-*` file in `.target/dev/auth` sends its requests to `api.anthropic.com`, so a test login only ever answers 401. The dev proxy's api-key credentials have no auth file, so blocks show only for OAuth accounts.

### Run a plugin build on the dev proxy before the live one

### Change the page in `docs/` that describes a change in the same commit

# Validation round

### Release only after the round below passes, a bug fix included
Every agent of the Architect runs through the live proxy, and nobody else uses oneclaude, so the round proves that the plugin loads and routes, and takes minutes.

1. On `main` as it stands, before `cmod publish .`:

   ```bash
   make -C cli -j2 check
   cmod publish --dry-run .
   ```

   The `DevProxy` tests load the built plugin into a real proxy and route requests through it, and the dry run builds the program for every machine.
2. IF the release changes the dashboard: prove it on the dev proxy's panel with /test-website.
3. After `cmod publish .`, on the Mac and on devbox:

   ```bash
   cmod update oneclaude && oneclaude --version
   ssh -o BatchMode=yes devbox 'cmod update oneclaude && oneclaude --version'
   ssh -o BatchMode=yes devbox 'tail -n 40 /root/.cli-proxy-api/logs/main.log'
   ```

   Both print the new version, and the log shows requests answered after the update with no plugin error. When it shows an error, publish the previous version's code again under a new number.
