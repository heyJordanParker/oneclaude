# Read the usage from another mod

oneclaude's program provides the interface `oneclaude/Pool` to every app on the computer, so a mod in Claude Code, Herdr, or the browser reads what the usage line and the Accounts view show, acts on an account, and hears each change. cmod-claude-code draws the usage line and the Accounts view from it.

The program is `oneclaude serve`, which cmod runs as the mod's one copy on the computer while a Claude Code session runs oneclaude. It follows the proxy that `ANTHROPIC_BASE_URL` names in Claude Code's user settings, whichever session started it.

Type the interface in your mod's `types/index.d.ts` with the shape oneclaude's [types/index.d.ts](../types/index.d.ts) gives it, then ask for the provider:

```ts
import { providers } from '../node_modules/@cmodjs/core/mod.js'

const [pool] = await providers('oneclaude/Pool')
const { reading, problem } = await pool.status()
pool.onChange({}, async () => draw(await pool.status()))
```

`providers` lists the program, with `mod: 'oneclaude'` and `program: 'oneclaude'`, once a session started it, so a mod that waits for it listens to `cmod/Providers` `Change`.

## Methods

- `status()` answers `{ reading, problem }`. `reading` is the proxy's latest status and the proxy's blocks, or `null` before the proxy first answers. `problem` is why the latest ask brought no status, `'proxy-down'`, `'plugin-off'`, or `'unreadable'`, while `reading` stays the last one the proxy sent.
- `usage({ period, by, units, project })` answers the Usage table the Accounts view shows, or `null` when the proxy sends none. `by` also takes `'worktree'`, a row per Git checkout such as `'dent/design'`, `'session'`, a row per Claude Code session id, and `'minute'`, which steps `'today'` or `'yesterday'` by the minute and a longer period as `'time'` does. `project`, a repository's name such as `'oneclaude'`, limits the table to the requests of all its worktrees and subfolders. A folder outside any repository goes by its own name. A full path such as `'/Users/me/Developer/dent/worktrees/design'` limits it to that one checkout.
- `history()` answers `{ now, accounts, log }` for the last 7 days, or `null` when the proxy sends none. Each account has its `hours`, oldest first, and each hour its requests, its tokens, and its `outcomes`: how many ended `'ok'`, `'cancelled'`, `'throttled'`, `'overloaded'`, `'quota'` for a refusal at the weekly limit, or `'error'`. An hour with no request is left out. `log` holds every event of those days, while `status()` holds those of the last 24 hours. The answer is about 180 KB on six busy accounts, so ask when your view opens, and not at each `Change`.
- `retry({ account })` clears the proxy's blocks on the account and asks Anthropic about it once, as Retry does. `reset({ account })` spends the limit reset Anthropic offers the account, as Reset does. Each takes the account's name, and rejects with the cause the view shows when the proxy did nothing.
- `panelLink({ page })` answers `{ href }`, the link to the proxy's panel at `'dashboard'` or `'sign-in'`, for your app to open or copy where the person is. The link holds oneclaude's management key after the `#`, which logs the panel in and which a browser never sends. Put it only in a browser or on the clipboard, never in a log, an error, or a view you draw.
- `openPanel({ page })` opens the proxy's panel, `'dashboard'` or `'sign-in'`, in this computer's browser, logged in with oneclaude's management key, as Open dashboard, Add account, and Sign in do. The key stays inside oneclaude. Over ssh, or on Linux with no display, it rejects, because the computer has no browser to open. Use `panelLink` in new code, because `openPanel` goes once no app calls it.
- `optimizePrompt()` answers `{ text }`, the prompt Optimize usage sends, worded from the last 30 days. Your mod sends it.

## Events

- `Change` is told each time the reading or the problem changes, with the status's `change` when the plugin counts its changes.

## In Claude Code

cmod-claude-code draws the usage line and the Accounts view from this interface. It also adds `/accounts`, which opens the view.
