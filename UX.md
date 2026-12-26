cmod-claude-code draws the usage line and the Accounts page in Claude Code, and its `UX.md` holds them. This file holds what oneclaude shows itself.

# Every place

## Read any text of oneclaude
Sees: the accounts together called "Combined usage", and never "pool".
Goes to: stays

# The dashboard

A page of the proxy's control panel in the browser, listed there as oneclaude. It follows the panel's light or dark theme.

## Open the dashboard from a button
Sees: the dashboard, already signed in, and never a password box.
Goes to: the dashboard

## Look at the top of the page
Sees: the versions of the plugin and the proxy, and when the page last updated. It updates by itself, and at once when they come back to its tab.
Goes to: stays

## Read the combined usage
Sees: one bar of the week's combined usage with a mark where an even spend would be now, then the percent used, the pace, when the next refill comes and how much it frees, how many agents run, and how many accounts there are. The pace is green under pace, orange over it, and red far over it. Accounts not read yet are counted beside it.
Goes to: stays

## Read the page while the proxy is down
Sees: the last reading, with one sentence on what is wrong: the proxy is not answering, oneclaude is off in it, or its status can't be read. It recovers by itself.
Goes to: stays

## Read a Claude account
Sees: a row with its name and plan, a bar of its week with its percent and pace, the time until it refills, its agents by model or "idle", and its requests of the last 7 days, with how many were throttled, overloaded, refused at the weekly limit, or failed. A spent account says "empty". An account in trouble has a badge.
Goes to: stays

## Read when an account refills
Sees: the time left in days, in hours under 2 days, and in minutes under an hour.
Goes to: stays

## Hover an account's agents
Sees: how many agents of each model the account has room for.
Goes to: stays

## Hover an account's badge
Sees: the reason, from Anthropic or the proxy. The badges are Disabled, Refused, Signed out, Signs out, Unavailable, Empty, No usage yet, Not read yet, and Refilled since its last reading.
Goes to: stays

## Press Add account
Sees: the panel's login page, for a Claude or a Codex account. The new account shows within a second of the login.
Goes to: the panel's login page

## Press Sign in
Sees: the button only on an account that is signed out or signs out soon, then the panel's login page. The account is back within a second of the login.
Goes to: the panel's login page

## Press Retry
Sees: the button only on a refused or unavailable account. It says Retrying, then the row shows the account's new state, or why the retry failed.
Goes to: stays

## Reset an account
Sees: Reset, with how many it holds, on every account that holds a reset, and on no other. A question names the reset and the account first. Then the button says Resetting, and the week refills, or the row says why it didn't.
Goes to: stays

## Press Disable or Enable
Sees: the button on every account. It says Disabling or Enabling, then the row's badge says Disabled or goes.
Goes to: stays

## Look at the usage by day
Sees: a column for each of the last 30 days, stacked by the largest rows of the chosen split, with the rest as Other and a legend. Hovering a column gives its date and its total.
Goes to: stays

## Look at the requests of the last 7 days
Sees: the week's requests, how many were throttled, overloaded, refused at the weekly limit, or failed, its tokens in and out and from cache, and a column for each hour with the failed part in another color. Hovering a column gives its hour and its counts.
Goes to: stays

## Look at the proxy's traffic
Sees: the requests of the last hours in columns of 10 minutes, with how many succeeded and failed, and each provider's credentials, requests, and success rate since the proxy started.
Goes to: stays

## Look at the proxy's credentials
Sees: how many are active, unavailable, and disabled, and how many each provider has.
Goes to: stays

## Look at the proxy's settings
Sees: its routing, retries, client and provider keys, models, upstream proxy, logging, WebSocket login, model prefix, version, and build date.
Goes to: stays

## Press a panel page's link
Sees: links to AI providers, Auth files, OAuth login, Quota, Config, Logs, and System.
Goes to: that page of the panel

## Open the page without the management key
Sees: everything but the proxy's traffic, credentials, and settings, and the buttons that change an account. In their place, one sentence that asks them to log in to the panel, and Open the panel.
Goes to: the panel's login

# The usage table

## Choose a period
Sees: 90 days, 30 days, 7 days, yesterday, and today, with 30 days chosen at first.
Goes to: stays

## Split the usage
Sees: one row per account, model, agent type, project, worktree, or time. A project is its Git repository, with all its worktrees and subfolders, or a folder outside any. A worktree's row names its project first, as in dent/design, and a project's main checkout has the project's name alone. Time picks hours, days, or weeks to fit the period. There is no split by Skill.
Goes to: stays

## Switch between cost and tokens
Sees: every cell and the chart below in dollars at API prices, or in tokens.
Goes to: stays

## Read a row
Sees: its input, output, cache writes, and cache reads, how much of its input came from the cache, its share, and its total. A cached share under 90% has the warning color. The last row adds up all of them.
Goes to: stays

## Read a row called Not recorded
Sees: under the table, which requests those are.
Goes to: stays

# The log

## Read what happened
Sees: one plain sentence for each event, newest first, with its time and WARN or INFO, over the last 7 days.
Goes to: stays

## Press Show all
Sees: the button when there are more than 10 lines, with how many there are. Then every line, and Show fewer.
Goes to: stays

# The proxy's settings page for oneclaude

## Change a setting
Sees: the agent limits and whether they are on, whether they lower themselves, how long a refused subagent waits, how long a conversation stays on its account, and how often an idle account's usage is read, each with one sentence on what it does and its default.
Goes to: stays

# The conversation

## Start a subagent while every account is full
Sees: the agent told which limit is reached and when to try again, as "Every Claude account is at its Opus limit of 19 agents. Retry this subagent in 3 minutes."
Goes to: stays

# The install

## Install, update, or remove oneclaude
Sees: a progress bar that names each step in Claude Code, and a line for each step in a terminal: finding the proxy, adding oneclaude, bringing over the Claude login, and starting the proxy.
Goes to: stays

## Enter the management key
Sees: the question only when the proxy has a key of its own that oneclaude doesn't hold, in the Install oneclaude tab, with what the key is for. After save: saved, that the proxy refused the key, or that it didn't answer.
Goes to: stays

# The terminal

## Run oneclaude install or oneclaude remove
Sees: a line for each step, and the reason when one fails. Each takes the proxy's config file, and finds it on its own without one.
Goes to: stays

## Run oneclaude --version
Sees: the version.
Goes to: stays

## Run oneclaude alone
Sees: what it is, and each command with what it does.
Goes to: stays
