# How it works

oneclaude uses every Claude subscription you have together. Claude Code sends each request to [CLIProxyAPI](https://github.com/router-for-me/CLIProxyAPI) at its `ANTHROPIC_BASE_URL`, `127.0.0.1:8317` on this machine by default, which holds a login for each of your accounts. oneclaude is the proxy's scheduler plugin: for each request, the proxy asks it which account to use.

```text
Claude Code ──request──> CLIProxyAPI at ANTHROPIC_BASE_URL ──one of your logins──> Anthropic
                               │
                               │ asks which account
                               ▼
                         oneclaude plugin ──status.json──> the oneclaude mod in Claude Code
                               ▲
                               └──session record──────── the oneclaude mod in Claude Code
```

The proxy can run on another machine, and every machine whose `ANTHROPIC_BASE_URL` names it shares it ([A proxy on another machine](installation.md#a-proxy-on-another-machine)).

## Which account a conversation gets

New conversations share the accounts in proportion to the weekly quota each has left per hour until its week resets, as Envoy's weighted least request balancer shares requests: each goes to the account with the fewest agents for its share. An account with 40% left and a day to go gets more agents than one with 60% left and five days to go, because quota left at a reset is lost, and no account takes every agent, so no account hits Anthropic's limits while others sit idle. An account oneclaude has no reading for yet counts as a full week left over a full week.

An account that used its whole week, or that Anthropic turned away, gets no new conversations until it refills.

An account that used 95% of its week or more and holds a reset gets as big a share as the account with the most quota left per hour. It reaches 100% within hours, where its reset gives back a whole week instead of a few percent, while the other accounts keep their agents. While every account is that full, they share evenly.

## Resets

Anthropic gives a Claude plan a limit reset from time to time, which refills a week at once and keeps the reset day. oneclaude reads which reset each account holds with its usage, from the same `/api/oauth/usage` Claude Code's `/limit-reset` reads, and shows **Reset**, with how many it holds, on every account that holds one that refills its week, whether or not Anthropic lets it be used yet. Reset spends it through Anthropic's `reset_rate_limits`, as `/limit-reset` does, then reads the account's usage at once.

oneclaude reads an account whose week is spent every 5 minutes, as it takes no requests that would show its usage. When a reading shows the week back near 0, from Reset, `/limit-reset` or claude.ai, oneclaude logs `jarvis's week was reset: it had used 100%.`, clears the proxy's blocks on the account, which the proxy set until the week's own reset, and new conversations go to it again.

## Why a conversation stays on its account

Claude Code caches each conversation's prompt on Anthropic's side, and the cache belongs to one account. So a conversation stays on its account while that account has as much of its prompt cached as any other, and its cache keeps hitting.

A conversation moves when another account with room for it cached more of its messages for the same model. This happens to sessions that share text a mod changes, such as one chat for several sessions: the first session to send the new text writes it to its account's cache, and the others go there and read it. In the middle of a turn a conversation stays, because only its own account cached the last step.

A conversation idle for longer than an hour, `affinity.ttl`, can also move to another account, because its cache has gone cold by then. oneclaude knows a conversation by the session and agent ids Claude Code sends with each request. It keeps each conversation's account in `agents.json`, so a reload or an update of the plugin keeps every conversation where it was.

## Why a fork starts on its parent's account

A new conversation whose messages start the way another conversation's do, such as a fork of a session, goes to the account that cached those messages, as long as that account has room for another agent. Inference gateways such as Kubernetes' Gateway API Inference Extension send a request to the server that holds its cached prefix the same way. So the fork reads its parent's conversation from the cache instead of writing it again on another account. oneclaude remembers which account holds each conversation for an hour, `affinity.ttl`, and only by its messages: every session shares Claude Code's system prompt and tools, so those alone send no new conversation anywhere. A fork still counts as its own agent, so an account at its limit sends the next fork to the account the shares pick.

## Why a subagent can wait

An account runs only so many agents of one model at once before Anthropic throttles it. oneclaude keeps a limit for each plan and model family. The defaults for Claude Max 20x are 19 Opus and 6 Fable agents at once, the most one account ran without a throttle in four months of Claude Code transcripts. Sonnet and Haiku take Opus's 19, because Anthropic gives each model its own bucket of the same size. Other plans start from the same numbers.

An agent counts from its request until Claude ends its turn, so also while it runs a tool. Then it leaves its place to another agent, and counts again at its next message. An agent you stop in the middle of a turn counts for 5 minutes after its last request. A request that offers no tools, such as a mod's question to a model, is no agent's turn: it goes to its agent's account and takes no place.

A new subagent goes only to an account under its limit for the subagent's model. When every account is at its limit, oneclaude answers the subagent with a rate-limit error:

```text
Every Claude account is at its Opus limit of 19 agents. Retry this subagent in 3 minutes.
```

The agent that started the subagent reads that and starts it again later. oneclaude turns away only new subagents, never a main conversation or a subagent that is already running.

### Limits that correct themselves

Anthropic can throttle an account below its limit. When throttles below a plan's limit for one model come on 3 separate days, across 2 or more accounts, within 14 days, oneclaude lowers that limit to the most agents that ran in any of those throttles, and logs the change. `limits.self-correct: false` turns this off, and `limits.override` sets a limit by hand ([Configuration](configuration.md)).

## Where the usage comes from

Every reply from Anthropic carries the account's weekly usage in its rate-limit headers, so oneclaude reads usage from the replies your agents already get, at no extra cost. An account that answered nothing for an hour, `quota.poll-interval`, gets one small usage read.

An account whose login Anthropic rejects (401) shows as signed out. A request that Anthropic rejects signs nothing out on its own, because the proxy renews an expired login with its refresh token and sends the request again. oneclaude then checks the login the proxy holds on disk: at once when the proxy rewrites its file, else within a minute. Only a login Anthropic rejects in that check shows as signed out, such as one whose refresh token Anthropic revoked, or a copy of Claude Code's login whose token expired while no Claude Code ran. An account whose login Anthropic refuses (403), such as `OAuth authentication is currently not allowed for this organization.`, shows as refused, with that reason in the log, each until it answers again. oneclaude places no new agent on either while another account can take it, and moves a conversation off it. It reads the usage of each again 30 minutes after a read that failed, so a refused account, as after a failed payment, comes back by itself once Anthropic accepts it. **Sign in** on a signed-out account's row in `/accounts` opens the proxy's login page, and **Retry** on a refused one asks Anthropic at once.

The proxy renews a Claude login 4 hours before it runs out. After a failed renewal it tries again in 5 minutes, or, when Anthropic answers `invalid_grant`, as for a refresh token that expired, after 1, 2, 4, 8 and 16 minutes, then every 30. The proxy tells no plugin about a failed renewal, so oneclaude reads when each login runs out from its file. A login the proxy holds a refresh token for that is still unrenewed an hour after its renewal was due shows as signing out, with when it runs out, but only while Anthropic has answered for the last 10 minutes with no request left unanswered. By then the proxy tried at least 6 times, and at least twice with a working network, so only a sign-in renews it. A renewal that failed because the network was down renews once it is back, and shows nothing. The warning stays until the login file changes, and logs once. A copy of Claude Code's login holds no refresh token, so Claude Code renews it and it never shows here.

oneclaude watches the folder that holds the proxy's logins, which the install names in its `auth-dir` setting ([Configuration](configuration.md#auth-dir)). When a login file is written, added or removed, as a sign-in does, it lists the accounts again, drops an account whose file is gone, clears the proxy's blocks on a signed-out or refused account whose login changed, and reads the usage at once of each account that is signed out, refused, not read yet, or whose login a request found rejected. The proxy lists a new login only once its own watch read the file, so oneclaude asks it again until it does, for up to 2 seconds. So a new account joins the others, and an account you sign in again shows signed in under the prompt, within a second. A write that comes as several file events counts once.

oneclaude routes no Codex requests, and logs each one a Codex account answered, for [Usage](usage.md#usage). It reads each Codex account's weekly usage from ChatGPT's usage endpoint, `chatgpt.com/backend-api/wham/usage`, so the Accounts tab can show it beside the Claude accounts.

## Blocks

The proxy blocks a model on an account, or the whole account, after some failed requests, and sends it nothing until the block ends. A block after Anthropic rate limits an account is right, and its row says `throttled`. Other blocks can outlive their cause: the proxy blocks a model on an account for 12 hours after a 404, even when the account answered that model a minute before.

- After a 404 on an account that answered that model within the last day, with no rate limit, spent week or failed login since, oneclaude clears every block the proxy holds on that account at once. A block like that can't be right.
- oneclaude's program reads every other block from the proxy's management API with the proxy's management key, and shows it on the account's row and under the prompt. **Retry** clears every block the proxy holds on that account and reads its usage at once, through the plugin, which logs it. A retry while one runs on that account asks Anthropic nothing more. oneclaude sends only the key the install or its install tab checked the proxy takes, because the proxy bans an address for 30 minutes after 5 refused keys.

Only the proxy knows its blocks, and the proxy checks the management key with bcrypt on every request, so oneclaude's program, which runs once per machine, reads them only when they may have changed. The plugin counts a blocks change at each event that may change them: a request Anthropic failed, the first answer after one, a retry, and a changed login file, after the plugin cleared the blocks a new login fixes. The first ask from a machine that the plugin answers with a new blocks change reads the blocks. The program keeps the reading in `blocks.json` in the mod's data folder under that change, so it has them after a restart.

## How the program follows the usage

`oneclaude serve` follows the usage for the whole machine, and provides it to cmod-claude-code, Herdr, and the browser ([Read the usage from another mod](pool.md)). No session asks the proxy for it.

The plugin counts each change to what its status says, leaving out what only the clock moves. The program asks for `status.json?after=<the last change it read>`, and the plugin holds the ask until the next change. With no change, the plugin answers after 20 seconds anyway, with the status as it is, and every answer says by when the next one comes at the latest, 25 seconds, under the 30 seconds Claude Code gives a mod's request. A proxy that sends nothing by then shows `proxy unreachable` until it answers. An ask that fails is asked again after 1, 2, 4, 8, then every 16 seconds, as cmod restarts a program. A plugin of oneclaude 0.9.3 or earlier answers at once, so the program asks it again a second after each answer, as it does a plugin that is handing over to its next version.

## How a session's record reaches the proxy

Each session sends its record on its own, one post at a time: as it starts, and when its project, its agents, its filters, or the proxy in Claude Code's settings changes. A record the proxy didn't take goes again after 1, 2, 4, 8, then every 16 seconds, until the proxy takes it. A filter whose mod doesn't run yet joins the same way. A session `/clear` starts never waits on a post of the session before it.

## The log

The plugin logs each event that changed where requests go, one sentence each, and keeps 7 days of it, 500 lines at most. The Accounts tab shows the last 24 hours and the dashboard all of it.

- **Rate limits**: `Anthropic rate limited work (429).` once per account until 10 minutes pass without one.
- **Overloads**: `Anthropic returned 529 Overloaded to work.` once per account the same way.
- **Other failures**: `Anthropic returned 500 Internal Server Error to work.`, with the status of the first error, once per account the same way.
- **Failed connections**: `oneclaude couldn't reach Anthropic: the DNS lookup of api.anthropic.com timed out.` when a request got no answer at all, with the cause of the first failure, such as `the connection was refused`, `the connection was reset` or `the connection dropped`. The 504 the proxy makes up when its own deadline passes counts the same, as `the request timed out`, while every other 504, such as one from Anthropic, logs as `Anthropic returned 504 Gateway Timeout to work.` A failed connection is the network of the proxy's machine, not an account, so it logs once for all accounts until 10 minutes pass without one, however many accounts the proxy tried.
- **404s**: `Anthropic returned 404 Not Found for Opus 5.5 on work.`, then `oneclaude cleared the proxy's blocks on work, set after a 404 for Opus 5.5.` when oneclaude cleared the blocks that followed, once per account the same way.
- **Retries**: `oneclaude retried work on request.` after **Retry**, or any call to the retry route, then the login line its answer brings.
- **Refused subagents**: `oneclaude refused a new Opus subagent: every account reached its limit of 19.` once per refusal spell. The line under the prompt says `agent limit reached` until 3 minutes, `subagents.retry-after`, pass without a refusal.
- **Lowered limits**: `oneclaude lowered the Opus agent limit from 19 to 17 after Anthropic rate limited accounts below 19 on 3 separate days.`
- **Logins**: `Anthropic rejected work's login (401).` or `Anthropic refused work's login (403): OAuth authentication is currently not allowed for this organization.` once, then `Anthropic accepted work's login again.` when the account answers again.

Requests Claude Code cancelled, which the proxy answers 499, are left out.

## Claude Seat Pacer

The proxy asks only one scheduler plugin which account to use. So the install turns off [Claude Seat Pacer](https://github.com/yuya-iwabuchi/cpa-plugin-claude-seat-pacer), another scheduler plugin, when it is on, and removing oneclaude turns it back on.

## What oneclaude keeps

The plugin keeps its files in cmod's data folder for oneclaude, `~/.local/share/cmod/data/oneclaude/`, which the install sets as its `data-dir`. cmod deletes the folder when you remove oneclaude. Versions before 0.7.10 kept them in `~/.cli-proxy-api/plugins/oneclaude/`, where the proxy listed each JSON file as a credential. Installing 0.7.10 moves them over before the proxy loads it. A file the new folder already holds stays, and lines an old version logged after the move go at the end of the log.

- `usage.json`: each account's last weekly usage reading, the log, and whether the request log holds the requests from before it;
- `limits.json`: the limits it lowered, and the throttles behind them;
- `agents.json`: each conversation's account;
- `requests.jsonl`: one line per request, kept for 90 days, with its Claude Code session, the cache key a filter gave it, its account, model, agent type, project, checkout, and tokens, which Usage and the dashboard's history add up;
- `install.key`: a random salt for the account ids it writes there;
- `records/<session id>.json`: each session's record, kept 30 days after its last change. cmod keeps its own files in `sessions/` beside it.

A request's agent type and project come from its session's record, which the oneclaude mod in that session sends the plugin, from whichever machine it runs on. The record holds the Git checkout the session runs in, or its folder outside any checkout, the name of the checkout's repository from its `origin` remote, the type of each subagent it started, and its filters ([Filters](filters.md)). Claude Code sends a custom agent's type only as `custom`, and no folder, so the requests alone can't say either. The mod sends the record as the session starts, as each subagent starts, and as a filter changes, with the proxy's management key. A request from a session that runs no oneclaude mod counts as Not recorded.

A program that calls the proxy itself runs in no session. It names its project in the `OpenAI-Project` header, which the OpenAI libraries send from their `project` option or the `OPENAI_PROJECT_ID` environment variable, on any of the proxy's endpoints. A session's own project comes before the header.

Versions before 0.5.1 logged no agent type or project. The first time 0.5.3 or later loads such a log, it fills them in once, in the background on two cores: each old request takes the agent type, project and model of the one request a transcript records with the same tokens within a minute. It reads only the transcripts written since the log's first request, from their end back to it. A request no transcript records stays Not recorded.

The first time 0.7.10 or later loads a data folder, it adds to the start of the log every request the transcripts record from the 90 days before the log's first request, up to a minute before it, so no request counts twice. Each has its model, tokens, agent type and project, and no account, because no transcript says which account answered, so Usage by account counts them as No account recorded. Claude Code writes a reply's lines as it streams, so each request id counts once, at its final tokens.

The plugin adds up the log when the proxy starts, in the background, and counts each request as it comes in, so Usage never waits on the file.

The install step notes whether it set the management key, whether Seat Pacer was on, and the management key the proxy took, in cmod's data folder for oneclaude, `~/.local/share/cmod/data/oneclaude/`. cmod records the one Claude Code setting the mod changed, `env.ANTHROPIC_BASE_URL`, so removing the mod takes out only that value.

## What leaves your machine

Your requests go to Anthropic, as they did before, through the logins the proxy holds. oneclaude adds three kinds of request, each with the account's own login:

- the usage read for a Claude account with no reply for an hour, to `api.anthropic.com`;
- a read of each Claude account's profile at `api.anthropic.com/api/oauth/profile`, for its plan, once a day;
- the weekly usage read for each Codex account, to `chatgpt.com`.

oneclaude sends nothing else. The proxy's control panel downloads its own page from GitHub the first time it opens, which is CLIProxyAPI's doing.

A proxy oneclaude installs listens on `127.0.0.1`, so only this machine reaches it, or on the address a shared `ANTHROPIC_BASE_URL` names, so the machines that share it reach it there. A proxy that was running before keeps its own `server.host` ([Installation](installation.md#1-finding-cliproxyapi)).

## What the proxy serves

The plugin adds these addresses to the proxy, which answer anyone who reaches the proxy, with no key:

- `/v0/resource/plugins/oneclaude/status.json`: the combined usage, every account, and the last 24 hours of the log, which oneclaude's program reads. Each account shows as the part of its address before the `@`. With `?after=<change>` it answers at the next change, or after 20 seconds. With `?device=<id>` it sets `reads_blocks` on the first answer to that machine that names a new blocks change. The program sends cmod's id for its machine, a hash that never shows the computer's own.
- `/v0/resource/plugins/oneclaude/history.json`: each account's requests by the hour, and the log, for the last 7 days.
- `/v0/resource/plugins/oneclaude/usage.json`: the Usage table for `?period=quarter`, `month`, `week`, `yesterday`, or `today`, by `?by=account`, `model`, `agent`, `project`, `worktree`, `session`, `time`, which steps by the hour over a day, the week over 90 days, and the day otherwise, or `minute`, which steps a day by the minute, sorted by `?units=cost` or `tokens`, for one project with `?project=<repository's name>`, or one checkout with `?project=<full path>`, with the last 30 days for the chart. The Accounts tab, the dashboard, and **Optimize usage** read it.
- `/v0/resource/plugins/oneclaude/dashboard`: the dashboard page, which the control panel shows under oneclaude in its plugin menu.

`POST /v0/management/plugins/oneclaude/retry` with `{"auth_index": "<the account's>"}` clears every block on that account, asks Anthropic about it once, logs it, and answers once Anthropic did. `POST /v0/management/plugins/oneclaude/session` with `{"session", "project", "repository", "agents", "filters"}` keeps a session's record, and refuses a filter that names neither a cmod interface nor an address on the proxy's machine. Both need the proxy's management key.
