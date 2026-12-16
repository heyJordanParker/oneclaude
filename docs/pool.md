# Read the pool from another mod

oneclaude provides the interface `oneclaude/Pool` from its session code, so another mod in the same Claude Code session reads what the pool line and the Accounts view show, acts on an account, and hears each change. cmod-claude-code draws the pool line and the Accounts view from it.

Type the interface in your mod's `types/index.d.ts` with the shape oneclaude's [types/index.d.ts](../types/index.d.ts) gives it, then ask for the provider:

```ts
import { providers } from '../node_modules/@cmodjs/core/mod.js'

const [pool] = await providers('oneclaude/Pool')
const { reading, problem } = await pool.status()
pool.onChange({}, async () => draw(await pool.status()))
```

`providers` lists no provider until oneclaude runs in the session, so a mod that waits for it listens to `cmod/Providers` `Change`.

## Methods

- `status()` answers `{ reading, problem }`. `reading` is the pool's latest status and the proxy's blocks, or `null` before the pool first answers. `problem` is why the latest ask brought no status, `'proxy-down'`, `'plugin-off'`, or `'unreadable'`, while `reading` stays the last one the pool sent.
- `usage({ period, by, units })` answers the Usage table the Accounts view shows, or `null` when the pool sends none.
- `retry({ account })` clears the proxy's blocks on the account and asks Anthropic about it once, as Retry does. `reset({ account })` spends the limit reset Anthropic offers the account, as Reset does. Each takes the account's name, and rejects with the cause the view shows when the pool did nothing.
- `openPanel({ page })` opens the proxy's panel, `'dashboard'` or `'sign-in'`, logged in with oneclaude's management key, as Open dashboard, Add account, and Sign in do. The key stays inside oneclaude.
- `optimizePrompt()` answers `{ text }`, the prompt Optimize usage sends, worded from the last 30 days. Your mod sends it.

## Events

- `Change` is told each time the reading or the problem changes, with the status's `change` when the plugin counts its changes.

## While cmod-claude-code runs

While cmod-claude-code is loaded in a session, oneclaude adds no pool line and no Accounts view there, so turning cmod-claude-code on or off in `/plugin` swaps between the two. `/accounts` stays oneclaude's command.
