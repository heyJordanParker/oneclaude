# oneclaude

**Every Claude subscription you have, used together.** oneclaude sends each new Claude Code conversation to the account that most needs spending: the one with the most weekly quota left per hour until its week resets, so no account's quota goes to waste at its reset. It keeps each conversation on its account while its prompt cache is warm, and shows their combined usage under the prompt.

```text
████████▊███▋███████  63% · 19% over pace · next refill in 2d · 14 agents [ + ]
```

`/accounts` opens your accounts in a tab of cmod's Sidebar beside the conversation, or of Herdr's panel beside the terminal:

```text
Combined usage    ████████▊███▋███████  63%
                  19% over pace · next refill in 2d frees 17% · 14 agents

Claude accounts

work              ██████████▉█████████  70%
                  15% over pace · refills in 3d · 2 opus

personal          ███████▋███▎████████  56%
                  18% over pace · refills in 4d · idle

spare             ████████████████████  empty
                  refills in 2d · idle

Codex accounts

work              █▋████▌█████████████  8%
                  24% under pace · refills in 5d

Log

18:09:12  WARN  Anthropic rate limited work (429).

[ Open dashboard ]  [ Add account ]
```

oneclaude has two parts:

- **A routing plugin for [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI)**, the local proxy that holds your accounts. The plugin picks the account for each conversation, holds back a new subagent when every account is full, and serves a dashboard inside the proxy's own control panel.
- **A Claude Code mod** built with [cmod](https://github.com/heyJordanParker/cmod). It points Claude Code at the proxy, and tells the proxy each session's project, agents, and filters.

## Install

You need:

- macOS 13 or later on Apple silicon, or Linux with systemd on arm64 or x64
- [Claude Code](https://code.claude.com)
- one or more Claude Pro or Max subscriptions
- on macOS, [Homebrew](https://brew.sh), unless CLIProxyAPI is already running
- Node.js with npm, or Bun, to install cmod

Install cmod once, then oneclaude and the mod that draws its usage:

```bash
npm install -g @cmodjs/cli
cmod install heyJordanParker/oneclaude
cmod install heyJordanParker/cmod-claude-code
```

[cmod-claude-code](https://github.com/heyJordanParker/cmod-claude-code) draws your combined usage and `/accounts` in Claude Code. Without it, oneclaude still picks the account for every request, and the [dashboard](docs/usage.md#the-dashboard) shows your usage.

cmod downloads the `oneclaude` program from this repository's release and checks it against the release's `SHA256SUMS`, and the install step:

1. finds CLIProxyAPI, or installs it, with Homebrew on macOS and from its release on Linux, and keeps it on this machine only, or uses the proxy on another machine that Claude Code's `ANTHROPIC_BASE_URL` names;
2. adds the routing plugin to the proxy;
3. copies the Claude account Claude Code is logged in to into the proxy, as its first account;
4. starts the proxy.

Start a new Claude Code session. oneclaude points Claude Code at the proxy, and your combined usage shows under the prompt.

You can also install it from inside Claude Code:

```text
/plugin marketplace add heyJordanParker/oneclaude
/plugin install oneclaude@oneclaude
/plugin marketplace add heyJordanParker/cmod-claude-code
/plugin install cmod-claude-code@cmod-claude-code
```

[Installation](docs/installation.md) covers each step, what it changes on your machine, updates, and removal.

## Add your other accounts

Run `/accounts` and press **Add account**. The proxy's control panel opens at its OAuth login page, after its password, the management key, the first time. Log in to each Claude subscription you have. A Codex (ChatGPT) account added there shows its weekly usage too.

## Use it

Nothing changes in how you work. Every new conversation goes to the account that most needs spending, and a running conversation stays where it is.

- **The line under the prompt** shows your accounts' combined weekly usage, whether you spend it right now faster or slower than the quota lasts, the next refill, and the agents running now. It names a signed-out or blocked account, or the agent limit, only while it needs you. `+` opens the Accounts tab.
- **`/accounts`** shows each account, with **Sign in** or **Retry** where one needs it, the Codex accounts, the combined usage, and the log of the last 24 hours.
- **Usage** in `/accounts` adds up what your accounts used today, yesterday, or over 7, 30 or 90 days, by account, model, agent type, project, or time: input, output, cache writes, and cache reads, at API prices or in tokens. **Optimize usage** asks Claude to make it cost less.
- **Open dashboard** opens the dashboard in the proxy's control panel: usage, 7 days of requests and of the log, each account's agents, the proxy's traffic, and adding, turning off, or signing in again to an account.

[Usage](docs/usage.md) explains every number on screen.

## Documentation

- [Installation](docs/installation.md): what the install changes, updates, and removal
- [Usage](docs/usage.md): the line under the prompt, the Accounts tab, its Usage table, and the dashboard
- [How it works](docs/how-it-works.md): how oneclaude picks an account, holds back subagents, and reads usage
- [Configuration](docs/configuration.md): every setting of the routing plugin
- [Filters](docs/filters.md): let your mod rewrite, answer, or watch a session's Claude requests and responses
- [Read the usage from another mod](docs/pool.md): let your mod read and act on what the usage line and the Accounts view show
- [Contributing](CONTRIBUTING.md): build, test, and run oneclaude from a checkout
- [Releasing](docs/releasing.md): publish a version

## License

[MIT](LICENSE). The proxy plugin's C boundary is adapted from [cpa-plugin-claude-seat-pacer](https://github.com/yuya-iwabuchi/cpa-plugin-claude-seat-pacer), credited in [cli/NOTICE](cli/NOTICE).
