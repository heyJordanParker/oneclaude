import { expect, setDefaultTimeout, test } from 'bun:test'
import { type HttpResponse } from '../node_modules/@cmodjs/core/mod.js'
import { oneclaude } from '../src/mod.js'
import { clockOf, LOCAL_POOL, momentOf, troublesOf, until } from '../src/status.js'
import type { Blocks } from '../types/index.js'
import { BAR, BLOCKS_FILE, answering, blocksFile, following, hintLines, now, pooled, ranOn, readingBlocks, row, sentKeys, settingsUpdates, signedIn, since, status, stored, testOneclaude, textOf } from './helpers.js'

// A slow machine fails no test: only one that hangs reaches this.
setDefaultTimeout(600_000)

test('/accounts shows the combined usage, every account with its pace, and the log newest first', async () => {
  const tested = answering({ text: JSON.stringify(status) })
  await tested.type('/accounts')
  const pane = (await tested.shown.view.lines()).join('\n')
  expect(pane).toContain('9% under pace · next refill in 2d frees 11% · 14 agents')
  expect(pane).toContain('26% over pace · refills in 6d · 9 opus, 2 haiku')
  expect(pane).not.toContain('/19')
  expect(pane).toMatch(/^\s*╭─+╮\n\s*│ Combined usage /)
  expect(pane).toContain('Combined usage')
  expect(pane).toContain('[ Open dashboard ]')
  expect(pane).toContain('[ Add account ]')
  expect(pane).toContain('refills in 3h · idle')
  expect(pane).toContain('not read yet')
  expect(pane).toContain(`${clockOf('2026-10-15T15:30:00Z')}  INFO  oneclaude cleared the proxy's blocks on lamport`)
  expect(pane).toContain(`${clockOf('2026-10-15T13:00:00Z')}  WARN  Anthropic rate limited turing (429).`)
  expect(pane.indexOf("oneclaude cleared the proxy's blocks")).toBeLessThan(pane.indexOf('Anthropic rate limited'))
})

test('/accounts starts every account\'s bar in one column, whatever the length of its name', async () => {
  const tested = answering({ text: JSON.stringify(status) })
  await tested.type('/accounts')
  const lines = await tested.shown.view.lines()
  const barAt = (name: string) => {
    const line = lines.find((each) => each.trimStart().startsWith(`${name} `))
    if (line === undefined) throw new Error(`no row for ${name}`)
    return line.indexOf('█', line.indexOf(name) + name.length)
  }
  expect(barAt('turing')).toBe(barAt('lamport'))
})

test('/accounts puts each account\'s trouble on its row in a word or two, with the one button that fixes it', async () => {
  const reason = 'OAuth authentication is currently not allowed for this organization.'
  const troubled = {
    ...status,
    accounts: [
      ...status.accounts.map((account) => (
        account.name === 'jarvis' ? { ...account, signed_out: true } : account.name === 'lamport' ? { ...account, throttled_at: '2026-10-15T15:48:00Z' } : account
      )),
      { ...status.accounts[0]!, name: 'hopper', auth_index: 'h1', refused: reason },
    ],
  }
  const blocks = { t1: [{ scope: 'model', model_key: 'claude-opus-5-5', reason: 'not_found', retry_at: '2026-10-15T20:50:00Z' }] }
  const tested = answering({ text: JSON.stringify(troubled) }, blocks)
  await tested.type('/accounts')
  const pane = (await tested.shown.view.lines()).join('\n')
  expect(pane).toMatch(/jarvis +signed out {2}\[ Sign in \]\n/)
  expect(pane).toMatch(/hopper +refused {2}\[ Retry \]\n/)
  expect(pane).not.toContain(reason)
  expect(pane).toContain(`blocked until ${momentOf('2026-10-15T20:50:00Z', now)}  [ Retry ]`)
  expect(pane).toContain('throttled 12m ago')
})

test('an account whose login the proxy can\'t renew keeps its bar, shows when it signs out with Sign in, and says under the prompt how long it has left', async () => {
  const signsOutAt = '2026-10-15T23:15:00Z'
  const troubled = { ...status, accounts: status.accounts.map((account) => (account.name === 'lamport' ? { ...account, signs_out_at: signsOutAt } : account)) }
  const tested = answering({ text: JSON.stringify(troubled) })
  expect(await hintLines(tested)).toContain('· 1 account signs out in 7h 15m')
  await tested.type('/accounts')
  const pane = (await tested.shown.view.lines()).join('\n')
  expect(pane).toMatch(/lamport .*empty/)
  expect(pane).toContain(`signs out at ${momentOf(signsOutAt, now)}  [ Sign in ]`)
  const second = { ...troubled, accounts: troubled.accounts.map((account) => (account.name === 'turing' ? { ...account, signs_out_at: '2026-10-16T09:00:00Z' } : account)) }
  expect(troublesOf(second, {})).toEqual([{ text: '2 accounts sign out in 7h 15m', key: 'account-lamport' }])
})

test('Sign in, Add account and Open dashboard open the proxy\'s pages in the browser, logged in with oneclaude\'s key, which no drawing holds', async () => {
  const tested = answering({ text: JSON.stringify({ ...status, accounts: status.accounts.map((account) => (account.name === 'jarvis' ? { ...account, signed_out: true } : account)) }) })
  const ran: (readonly string[])[] = []
  tested.fakes.process.run = ranOn('Darwin', ran)
  await tested.type('/accounts')
  expect(JSON.stringify(await tested.shown.view.lines())).not.toContain('oneclaude&')
  await tested.shown.view.press('sign-in-jarvis')
  await tested.shown.view.press('add-account')
  await tested.shown.view.press('open-dashboard')
  await tested.settle()
  expect(ran.filter((argv) => argv[0] === 'open')).toEqual([
    ['open', signedIn('/oauth')],
    ['open', signedIn('/oauth')],
    ['open', signedIn('/plugin-pages/oneclaude/0')],
  ])
})

test('Sign in copies the login page\'s link where the computer has no browser to open', async () => {
  const tested = answering({ text: JSON.stringify({ ...status, accounts: status.accounts.map((account) => (account.name === 'jarvis' ? { ...account, signed_out: true } : account)) }) })
  tested.fakes.process.run = ranOn('Linux', [])
  await tested.type('/accounts')
  await tested.shown.view.press('sign-in-jarvis')
  await tested.settle()
  expect(tested.calls.filter((call) => call.call === 'ui.copy').map((call) => (call.args[0] as { readonly text: string }).text)).toEqual([signedIn('/oauth')])
})

test('every account with a banked reset shows Reset, whatever its usage, which asks first, then spends it with oneclaude\'s key', async () => {
  const offer = { grant: 'full-reset-2611', label: 'One full limit reset (November 2026)', left: 1, expires: '2026-12-10T22:00:00Z' }
  const offered = { ...status, accounts: status.accounts.map((account) => (account.name === 'turing' ? { ...account, used: 0.97, reset: offer } : account.name === 'lamport' ? { ...account, reset: offer, used: 0.4, empty: false } : account)) }
  const asked: { url: string; key?: string; body?: string }[] = []
  const tested = testOneclaude({ files: stored('oneclaude') })
  tested.fakes.http.fetch = async (url, init) => {
    if (url.endsWith('/reset')) {
      asked.push({ url, key: init?.headers?.['Authorization'], body: textOf(init?.body ?? '') })
      return { status: 200, ok: true, headers: {}, text: '{"status":"ok"}' }
    }
    return { status: 200, ok: true, headers: {}, text: url.endsWith('/auth-files') ? '{"files":[]}' : JSON.stringify(offered) }
  }
  await tested.type('/accounts')
  const pane = (await tested.shown.view.lines()).join('\n')
  expect(pane).toContain(`1 reset until ${momentOf(offer.expires, now)}  [ Reset ]`)
  expect(pane.match(/\[ Reset \]/g)).toHaveLength(2)
  await tested.shown.view.press('reset-turing')
  expect((await tested.shown.view.lines()).join('\n')).toContain('Use One full limit reset (November 2026) on turing?')
  expect(asked).toEqual([])
  await tested.shown.view.press('reset-confirm-turing')
  await tested.settle()
  expect(asked).toEqual([{ url: `${LOCAL_POOL}/v0/management/plugins/oneclaude/reset`, key: 'Bearer oneclaude', body: '{"auth_index":"t1"}' }])
})

test('Retry asks the plugin to retry the account, with oneclaude\'s key, and the row clears at the blocks change it counts', async () => {
  const asked: { url: string; method?: string; key?: string; body?: string }[] = []
  const { tested, pool } = pooled({ ...following, reads_blocks: true }, {
    files: stored('oneclaude'),
    other: (url, init) => {
      if (url.endsWith('/retry')) {
        asked.push({ url, method: init?.method, key: init?.headers?.['Authorization'], body: textOf(init?.body ?? '') })
        return { status: 200, ok: true, headers: {}, text: '{"status":"ok"}' }
      }
      const cooldowns = asked.length === 0 ? [{ scope: 'model', model_key: 'claude-opus-5-5', reason: 'not_found', retry_at: '2026-10-15T20:50:00Z' }] : []
      return { status: 200, ok: true, headers: {}, text: JSON.stringify({ files: [{ auth_index: 't1', provider: 'claude', cooldowns }] }) }
    },
  })
  await tested.type('/accounts')
  expect((await tested.shown.view.lines()).join('\n')).toContain('[ Retry ]')
  await tested.shown.view.press('retry-turing')
  expect(asked).toEqual([{ url: `${LOCAL_POOL}/v0/management/plugins/oneclaude/retry`, method: 'POST', key: 'Bearer oneclaude', body: '{"auth_index":"t1"}' }])
  pool.change({ ...following, change: 2, blocks_change: 2, reads_blocks: true })
  await tested.settle()
  expect((await tested.shown.view.lines()).join('\n')).not.toContain('[ Retry ]')
})

test('Retry names the cause when the pool clears no blocks: another oneclaude version, no answer, or the proxy\'s error', async () => {
  const troubled = { ...status, version: '0.10.0', accounts: status.accounts.map((account) => (account.name === 'turing' ? { ...account, refused: 'OAuth authentication is currently not allowed for this organization.' } : account)) }
  const pressed = async (answer: HttpResponse | Error) => {
    const tested = testOneclaude({ files: stored('oneclaude') })
    tested.fakes.http.fetch = async (url) => {
      if (url.endsWith('/retry')) {
        if (answer instanceof Error) throw answer
        return answer
      }
      return { status: 200, ok: true, headers: {}, text: url.endsWith('/auth-files') ? '{"files":[]}' : JSON.stringify(troubled) }
    }
    await tested.type('/accounts')
    await tested.shown.view.press('retry-turing')
    await tested.settle()
    return tested.shown.toasts.filter((toast) => toast.type === 'error').map(({ message, description }) => ({ message, description }))
  }
  const message = "Could not clear turing's blocks"
  expect(await pressed({ status: 404, ok: false, headers: {}, text: '' })).toEqual([{ message, description: '404 Not Found: the proxy runs oneclaude 0.10.0. Reload this session.' }])
  expect(await pressed(new Error('connection refused'))).toEqual([{ message, description: `${LOCAL_POOL} did not respond.` }])
  expect(await pressed({ status: 502, ok: false, headers: {}, text: '{"error":"auth not found"}' })).toEqual([{ message, description: '502: auth not found' }])
})

test('the mod sends only the management key oneclaude stored once the proxy took it', async () => {
  for (const key of ['oneclaude', 'their own key']) {
    const { sent } = await sentKeys(key)
    expect(sent.length).toBeGreaterThan(0)
    expect(sent.filter((each) => each !== `Bearer ${key}`)).toEqual([])
  }
  expect((await sentKeys(undefined)).sent).toEqual([])
})

test('a key the proxy refuses is emptied, so no session sends it again and the key step asks', async () => {
  const refused = await sentKeys('a changed key', 401)
  expect(refused.sent.length).toBeGreaterThan(0)
  expect(refused.sent.filter((each) => each !== 'Bearer a changed key')).toEqual([])
  expect(refused.file).toBe('')
  expect((await sentKeys('', 401)).sent).toEqual([])
})

test('each trouble under the prompt opens /accounts at the row of the account it names, or at the accounts', () => {
  const troubled = {
    ...status,
    pool: { ...status.pool, limit_reached: true },
    accounts: status.accounts.map((account) => (account.name === 'jarvis' ? { ...account, signed_out: true } : account)),
  }
  const blocks = { t1: [{ model: 'claude-opus-5-5', until: '2026-10-15T20:50:00Z', reason: 'not_found' }] }
  expect(troublesOf(troubled, blocks)).toEqual([
    { text: '1 account signed out', key: 'account-jarvis' },
    { text: '1 account blocked', key: 'account-turing' },
    { text: 'agent limit reached', key: 'accounts' },
  ])
})

test('a login block the proxy holds while it renews the login names no trouble', () => {
  const blocks = { j1: [{ until: '2026-10-15T20:50:00Z', reason: 'unauthorized' }], t1: [{ until: '2026-10-15T20:50:00Z', reason: 'invalid_grant' }] }
  expect(troublesOf(status, blocks)).toEqual([])
})

test('/accounts shows the newest 10 log lines and counts the rest', async () => {
  const log = Array.from({ length: 12 }, (_, i) => ({ at: new Date(Date.parse(now) - (12 - i) * 60_000).toISOString(), level: 'WARN' as const, text: `Anthropic rate limited turing (429). ${i}` }))
  const tested = answering({ text: JSON.stringify({ ...status, log }) })
  await tested.type('/accounts')
  const pane = (await tested.shown.view.lines()).join('\n')
  expect(pane).toContain('(429). 11')
  expect(pane).toContain('(429). 2')
  expect(pane).not.toContain('(429). 1\n')
  expect(pane).toContain('2 earlier lines on the dashboard')
})

test('/accounts leaves the log out when nothing happened', async () => {
  const tested = answering({ text: JSON.stringify({ ...status, log: [] }) })
  await tested.type('/accounts')
  expect((await tested.shown.view.lines()).join('\n')).not.toContain('Log')
})

test('/accounts shows each Codex account apart from the Claude pool', async () => {
  const tested = answering({ text: JSON.stringify(status) })
  await tested.type('/accounts')
  const pane = (await tested.shown.view.lines()).join('\n')
  expect(pane.indexOf('Claude accounts')).toBeLessThan(pane.indexOf('Codex accounts'))
  expect(pane).toContain('52% under pace · refills in 1d 5h')
})

test('every section title has an empty line under it, and every bar an empty line between it and the next', async () => {
  const tested = answering({ text: JSON.stringify(status) })
  await tested.type('/accounts')
  const pane = (await tested.shown.view.lines()).map((row) => row.trim()).join('\n')
  expect(pane).toContain('Claude accounts\n\nturing ')
  expect(pane).toContain('Codex accounts\n\nada ')
  expect(pane).toContain('Log\n\n')
  expect(pane).toContain('Weekly resets\n\n')
  const barRows = pane.split('\n').map((row, index) => (BAR.test(row) ? index : -1)).filter((index) => index >= 0)
  expect(barRows).toHaveLength(6)
  for (let i = 1; i < barRows.length; i++) expect(barRows[i]! - barRows[i - 1]!).toBeGreaterThan(1)
})

test('a Sidebar too narrow for one line puts each row\'s facts under its bar, and every bar starts in its column', async () => {
  const tested = answering({ text: JSON.stringify(status) })
  await tested.type('/accounts')
  const rows = await tested.shown.view.lines()
  const barStart = (row: string): number => row.search(BAR)
  const header = rows.find((row) => row.includes('Combined usage'))!
  expect(header.replace(/│\s*$/, '').trimEnd().endsWith('58%')).toBe(true)
  const turing = rows.findIndex((row) => row.includes('turing ') && barStart(row) >= 0)
  expect(rows[turing]!.trimEnd().endsWith('40%')).toBe(true)
  expect(rows[turing + 1]!.indexOf('26% over pace')).toBe(barStart(rows[turing]!))
  for (const name of ['turing ', 'lamport', 'ada ']) {
    const row = rows.find((each) => each.includes(name) && barStart(each) >= 0)!
    expect(barStart(row)).toBe(barStart(header))
  }
})

test('everything reads the pool Claude Code uses, on another machine too, and leaves its setting', async () => {
  const tested = testOneclaude({ files: stored('oneclaude') })
  tested.fakes.settings.read = async () => ({ env: { ANTHROPIC_BASE_URL: 'http://homeserver:8317/' } })
  const asked: string[] = []
  tested.fakes.http.fetch = async (url) => {
    asked.push(url)
    return { status: 200, ok: true, headers: {}, text: url.endsWith('/auth-files') ? '{"files":[]}' : JSON.stringify(status) }
  }
  expect(await hintLines(tested)).toContain('58% · 9% under')
  await tested.type('/accounts')
  const pane = (await tested.shown.view.lines()).join('\n')
  expect(pane).toContain('[ Open dashboard ]')
  expect(asked.length).toBeGreaterThan(2)
  expect(asked.filter((url) => !url.startsWith('http://homeserver:8317/'))).toEqual([])
  expect(asked).toContain('http://homeserver:8317/v0/management/auth-files')
  expect(settingsUpdates(tested)).toEqual([])
})

test('blocks are read only on a blocks change, by the one session the pool names on each machine, and the others take its reading', async () => {
  const { tested, pool, reads } = readingBlocks(following)
  expect(await hintLines(tested)).toContain('1 account blocked')
  pool.change({ ...following, change: 2, pool: { ...status.pool, used: 0.7, pace: 0.03 } })
  expect(await hintLines(tested)).toContain('1 account blocked')
  pool.change({ ...following, change: 3, blocks_change: 2 })
  expect(await hintLines(tested)).toContain('1 account blocked')
  expect(reads.count).toBe(0)
  pool.change({ ...following, change: 4, blocks_change: 3, reads_blocks: true })
  expect(await hintLines(tested)).not.toContain('blocked')
  expect(reads.count).toBe(1)
  expect(tested.calls.filter(({ call, args }) => call === 'fs.write' && args[0] === BLOCKS_FILE).map(({ args }) => JSON.parse(args[1] as string))).toEqual([{ change: 3, blocks: {} }])
  pool.change({ ...following, change: 5, blocks_change: 3 })
  await tested.settle()
  expect(reads.count).toBe(1)
})

test('a block whose time is up is gone, though no blocks change came since', async () => {
  const { tested } = readingBlocks({ ...following, now: '2026-10-15T21:00:00Z' })
  expect(await hintLines(tested)).not.toContain('blocked')
})

test('a failed read of the proxy\'s blocks keeps the last blocks, in this session and the others, and reads them at the next status', async () => {
  const failures: readonly (HttpResponse | Error)[] = [new Error('connection refused'), { status: 503, ok: false, headers: {}, text: 'busy' }, { status: 200, ok: true, headers: {}, text: '<html>' }]
  for (const failure of failures) {
    let reads = 0
    const { tested, pool } = pooled({ ...following, blocks_change: 2, reads_blocks: true }, {
      files: { ...stored('oneclaude'), [BLOCKS_FILE]: blocksFile(1) },
      state: { global: { reading: { status: following, blocks: (JSON.parse(blocksFile(1)) as { readonly blocks: Blocks }).blocks } } },
      other: (url) => {
        if (!url.endsWith('/auth-files')) return { status: 200, ok: true, headers: {}, text: '{"status":"ok"}' }
        reads++
        if (failure instanceof Error) throw failure
        return failure
      },
    })
    expect(await hintLines(tested)).toContain('1 account blocked')
    expect(tested.calls.filter(({ call, args }) => call === 'fs.write' && args[0] === BLOCKS_FILE)).toEqual([])
    expect(tested.shown.debug.join('\n')).toContain('oneclaude could not read the proxy\'s blocks')
    pool.change({ ...following, change: 2, blocks_change: 2 })
    await tested.settle()
    expect(reads).toBe(2)
  }
})

test('a row\'s details wrap between facts, never inside one', async () => {
  const tested = answering({ text: JSON.stringify(status) })
  await tested.type('/accounts')
  const pane = (await tested.shown.view.lines({ columns: 60 })).join('\n')
  expect(pane).toContain('14 agents')
  expect(pane).toContain('1 account not read yet')
  expect(pane).toContain('next refill in 2d frees 11%')
})

test('/accounts opens Accounts as a view beside the session, never a page, and closes it again', async () => {
  const tested = answering({ text: JSON.stringify(status) })
  await tested.type('/accounts')
  expect(await tested.shown.view.lines()).not.toHaveLength(0)
  await expect(tested.shown.page.lines()).rejects.toThrow()
  await tested.type('/accounts')
  await expect(tested.shown.view.lines()).rejects.toThrow()
})

test('/accounts lays each read Claude account\'s week on the days around now, soonest reset first, after every account', async () => {
  const tested = answering({ text: JSON.stringify(status) })
  await tested.type('/accounts')
  const rows = await tested.shown.view.lines()
  const pane = rows.join('\n')
  expect(pane.indexOf('Codex accounts')).toBeLessThan(pane.indexOf('Weekly resets'))
  expect(pane.indexOf('Weekly resets')).toBeLessThan(pane.indexOf('Usage'))
  expect(pane).toMatch(/lamport +█+│\S+ {2}in 3h {2}empty/)
  expect(pane).toMatch(/turing +\S+ {2}in 6d {2}60% left/)
  expect(pane.indexOf('in 3h  empty')).toBeLessThan(pane.indexOf('in 6d  60% left'))
  expect(pane).not.toMatch(/jarvis .*│/)
  const lanes = rows.flatMap((row, index) => (/(lamport|turing) .*│/.test(row) ? [index] : []))
  expect(lanes).toHaveLength(2)
  for (const lane of lanes) expect(rows[lane - 1]!.indexOf('│')).toBe(rows[lane]!.indexOf('│'))
})
