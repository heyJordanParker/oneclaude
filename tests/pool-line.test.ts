import { expect, setDefaultTimeout, test } from 'bun:test'
import { type HttpResponse } from '../node_modules/@cmodjs/core/mod.js'
import { poolBar } from '../src/components/pool-bar.js'
import { oneclaude, RETRY_MS } from '../src/mod.js'
import { BAR_WIDTH, CAP_LEFT, CAP_RIGHT, LOCAL_POOL, type Shown } from '../src/status.js'
import { BAR, KEY_FILE, answered, answering, colorsOf, following, hintLines, now, pooled, repeated, settingsUpdates, since, status, stored, terminalBar, testOneclaude, textOf } from './helpers.js'

// A slow machine fails no test: only one that hangs reaches this.
setDefaultTimeout(600_000)

test('the hint line shows the pool\'s bar, usage and pace', async () => {
  const line = await hintLines(answering({ text: JSON.stringify(status) }))
  expect(line.search(BAR)).toBe(0)
  expect(line).toContain('58% · 9% under')
  expect(line).not.toContain('warning')
  expect(line).toMatch(/\S \[ \+ \]/)
})

test('the hint line names only what needs the person: a signed-out account, a blocked one, the agent limit', async () => {
  const troubled = {
    ...status,
    pool: { ...status.pool, limit_reached: true },
    accounts: status.accounts.map((account) => (account.name === 'jarvis' ? { ...account, signed_out: true } : account)),
  }
  const blocks = {
    t1: [{ scope: 'model', model_key: 'claude-opus-5-5', reason: 'not_found', retry_at: '2026-10-15T20:50:00Z' }],
    l1: [{ scope: 'model', model_key: 'claude-opus-5-5', reason: 'quota', retry_at: '2026-10-15T19:00:00Z' }],
  }
  const line = await hintLines(answering({ text: JSON.stringify(troubled) }, blocks))
  expect(line).toContain('· 1 account signed out')
  expect(line).toContain('· 1 account blocked')
  expect(line).toContain('· agent limit reached')
  expect(line).not.toContain('2 accounts blocked')
})

test('the toggle after the line shows - while the Accounts page is open', async () => {
  const tested = answering({ text: JSON.stringify(status) })
  await tested.type('/accounts')
  expect(await hintLines(tested)).toContain('[ - ]')
  await tested.type('/accounts')
  expect(await hintLines(tested)).toContain('[ + ]')
})

test('the hint line says when the proxy does not answer', async () => {
  expect(await hintLines(answering(new Error('connection refused')))).toContain('oneclaude: proxy unreachable')
})

test('a session whose pool has not answered yet draws a waiting line', async () => {
  const { tested } = pooled(new Promise<HttpResponse>(() => {}))
  expect(await hintLines(tested)).toContain('oneclaude: reading accounts')
})

test('the hint line says when the proxy runs without the plugin', async () => {
  expect(await hintLines(answering({ status: 404, ok: false, text: '{"error":"unknown path"}' }))).toContain('oneclaude: plugin off')
})

test('the hint line says when the status cannot be read', async () => {
  expect(await hintLines(answering({ text: '<html>' }))).toContain('oneclaude: status unreadable')
})

test('the line keeps the last status and warns while the pool doesn\'t answer', async () => {
  const { tested, pool } = pooled(status)
  expect(await hintLines(tested)).toContain('58% · 9% under')
  pool.answer = new Error('connection refused')
  pool.lapse(RETRY_MS[0]!)
  const line = await hintLines(tested)
  expect(line.search(BAR)).toBe(0)
  expect(line).toContain('58% · 9% under')
  expect(line).toContain(since)
  await tested.type('/accounts')
  const page = (await tested.shown.view.lines()).join('\n')
  expect(page).toContain(since)
  expect(page).toContain('9% under pace · next refill in 2d frees 11%')
})

test('the newest answer wins: each change the pool answers replaces the line at once, and the next ask waits for the change after it', async () => {
  const { tested, pool } = pooled(following)
  expect(await hintLines(tested)).toContain('58% · 9% under')
  expect(pool.asked).toEqual([null, '1'])
  pool.change({ ...following, change: 2, pool: { ...status.pool, used: 0.7, pace: 0.03 } })
  expect(await hintLines(tested)).toContain('70% · 3% over')
  pool.change({ ...following, change: 3, pool: { ...status.pool, used: 0.75, pace: 0.08 } })
  expect(await hintLines(tested)).toContain('75% · 8% over')
  expect(pool.asked).toEqual([null, '1', '2', '3'])
  expect(new Set(pool.devices)).toEqual(new Set(['5f0e8c2a9b7d4e31a6c4d2b0e8f71a93']))
})

test('a pool silent past the time its last status named shows unreachable then, and its late answer clears the warning by itself', async () => {
  const { tested, pool } = pooled(following)
  expect(await hintLines(tested)).not.toContain('unreachable')
  pool.lapse(25_000)
  const line = await hintLines(tested)
  expect(line).toContain('58% · 9% under')
  expect(line).toContain(since)
  expect(tested.shown.debug.join('\n')).toContain(`${LOCAL_POOL} sent no status within 25000 ms`)
  pool.change({ ...following, change: 2, pool: { ...status.pool, used: 0.7, pace: 0.03 } })
  const cleared = await hintLines(tested)
  expect(cleared).toContain('70% · 3% over')
  expect(cleared).not.toContain('unreachable')
})

test('a failed ask asks again after 1, 2, 4, 8, then every 16 seconds, at once after the pool answers', async () => {
  const { tested, pool } = pooled(new Error('connection refused'))
  expect(await hintLines(tested)).toContain('oneclaude: proxy unreachable')
  for (const ms of [1000, 2000, 4000, 8000, 16_000]) {
    pool.lapse(ms)
    await tested.settle()
  }
  expect(pool.timers.filter((ms) => RETRY_MS.includes(ms))).toEqual([1000, 2000, 4000, 8000, 16_000, 16_000])
  expect(pool.asked).toHaveLength(6)
  pool.answer = following
  pool.lapse(16_000)
  expect(await hintLines(tested)).toContain('58% · 9% under')
  expect(pool.asked.slice(-2)).toEqual([null, '1'])
})

test('a plugin that answers at once, as 0.9.3 does, is asked again a second after each answer', async () => {
  const { tested, pool } = pooled(status)
  await hintLines(tested)
  expect(pool.asked).toEqual([null])
  pool.answer = { ...status, pool: { ...status.pool, used: 0.7, pace: 0.03 } }
  pool.lapse(1000)
  expect(await hintLines(tested)).toContain('70% · 3% over')
  expect(pool.asked).toEqual([null, null])
})

test('a session that starts while the pool doesn\'t answer shows the last status any session read, and warns', async () => {
  const { tested: first } = pooled(status)
  await hintLines(first)
  const tested = testOneclaude({ state: { global: first.state.global } })
  tested.fakes.http.fetch = async () => {
    throw new Error('connection refused')
  }
  const line = await hintLines(tested)
  expect(line).toContain('58% · 9% under')
  expect(line).toContain(since)
})

test('after /clear the line shows the last status while the pool holds the ask for its next change', async () => {
  const { tested } = pooled(following)
  await hintLines(tested)
  await tested.startSession({ source: 'clear', id: 'cleared-session' })
  expect(await hintLines(tested)).toContain('58% · 9% under')
})

test('the hint line points Claude Code at the proxy once the proxy answers, and only that setting', async () => {
  const tested = answering({ text: JSON.stringify(status) })
  await hintLines(tested)
  expect(settingsUpdates(tested)).toEqual([{ env: { ANTHROPIC_BASE_URL: LOCAL_POOL } }])
})

test('the hint line leaves Claude Code\'s settings file unwritten when it already points at the proxy', async () => {
  const tested = answering({ text: JSON.stringify(status) })
  tested.fakes.settings.read = async () => ({ env: { ANTHROPIC_BASE_URL: LOCAL_POOL } })
  await hintLines(tested)
  expect(settingsUpdates(tested)).toEqual([])
})

test('the hint line shows the pool while the proxy\'s blocks are still on their way', async () => {
  const tested = testOneclaude({ files: stored('oneclaude') })
  tested.fakes.http.fetch = async (url) => {
    if (url.endsWith('/auth-files')) return new Promise<HttpResponse>(() => {})
    return { status: 200, ok: true, headers: {}, text: JSON.stringify(status) }
  }
  expect(await hintLines(tested)).toContain('58% · 9% under')
})

test('the hint line leaves Claude Code alone while the proxy is down', async () => {
  const tested = answering(new Error('connection refused'))
  await hintLines(tested)
  expect(settingsUpdates(tested)).toEqual([])
})

test('the bar is exact to an eighth of a cell, rounds its ends, and the color change marks pace', () => {
  const drawn = terminalBar({ used: 0.51, pace: 0.29 })
  expect(drawn).toHaveLength(BAR_WIDTH)
  expect(drawn[0]).toEqual({ text: CAP_LEFT, color: 'inactive' })
  const cells = drawn.slice(1, -1)
  expect(cells.slice(0, 5)).toEqual(repeated({ text: '█', color: 'inactive' }, 5))
  expect(cells[5]).toEqual({ text: '▊', color: 'inactive', background: 'warning' })
  expect(cells.slice(6, 10)).toEqual(repeated({ text: '█', color: 'warning' }, 4))
  expect(cells[10]).toEqual({ text: '▎', color: 'warning', background: 'subtle' })
  expect(cells.slice(11)).toEqual(repeated({ text: '█', color: 'subtle' }, 9))
  expect(drawn.at(-1)).toEqual({ text: CAP_RIGHT, color: 'subtle' })
})

test('under pace the headroom shows in a lifted track, and a nearly empty bar turns red, darker over pace', () => {
  expect(colorsOf(terminalBar({ used: 0.25, pace: 0.5 }).slice(1, -1))).toEqual([...repeated('inactive', 5), ...repeated('promptBorder', 5), ...repeated('subtle', 10)])
  expect(terminalBar({ used: 1, pace: 1 }).every((cell) => cell.color === 'error' && cell.background === undefined)).toBe(true)
  const nearly = terminalBar({ used: 0.96, pace: 0.5 }).slice(1, -1)
  expect(colorsOf(nearly)).toEqual([...repeated('error', 10), ...repeated('diffRemoved', 10)])
  expect(nearly[19]).toEqual({ text: '▎', color: 'diffRemoved', background: 'subtle' })
})

test('in a terminal whose font has no rounded ends, the bar keeps its width with square ends', () => {
  const drawn = terminalBar({ used: 0.25, pace: 0.5 }, false)
  expect(drawn).toHaveLength(BAR_WIDTH)
  expect(drawn.every((cell) => cell.text !== CAP_LEFT && cell.text !== CAP_RIGHT)).toBe(true)
  expect(drawn[0]).toEqual({ text: '█', color: 'inactive' })
})

test('the line shows the pace the pool spends at now, and none while the pool can\'t know it', async () => {
  const spending = await hintLines(answering({ text: JSON.stringify({ ...status, pool: { ...status.pool, used: 0.83, even: 0.68, pace: -0.06 } }) }))
  expect(spending).toContain('83% · 6% under pace')
  const learning = await hintLines(answering({ text: JSON.stringify({ ...status, pool: { ...status.pool, pace: undefined } }) }))
  expect(learning).toContain('58% · next refill in 2d')
  expect(learning).not.toContain('pace')
})

test('a poll that moves the pool less than an eighth of a cell draws the same bar, so no session repaints', () => {
  const drawn = (shown: Shown): string => {
    const element = poolBar(shown) as unknown as Record<symbol, unknown>
    return JSON.stringify(Object.getOwnPropertySymbols(element).map((key) => element[key]))
  }
  expect(drawn({ used: 0.520541, pace: 0.4 })).toBe(drawn({ used: 0.520608, pace: 0.400033 }))
  expect(drawn({ used: 0.52, pace: 0.4 })).not.toBe(drawn({ used: 0.53, pace: 0.4 }))
})

test('a status that moves nothing the pool line shows leaves the line as it was, so the widget redraws nothing', async () => {
  const { tested, pool } = pooled(following)
  await hintLines(tested)
  const before = tested.state.memory.line
  pool.change({ ...following, change: 2, now: new Date(Date.parse(following.now) + 1000).toISOString(), pool: { ...following.pool, used: following.pool.used + 0.0001 } })
  await tested.settle()
  expect(tested.state.memory.line).toBe(before)
  pool.change({ ...following, change: 3, pool: { ...following.pool, agents: following.pool.agents + 1 } })
  await tested.settle()
  expect(tested.state.memory.line).not.toBe(before)
})

test('a pool that answers with the same change draws nothing and writes nothing', async () => {
  const records: string[] = []
  const { tested, pool } = pooled(following, {
    files: stored('oneclaude'),
    other: (url, init) => {
      if (url.endsWith('/session')) records.push(textOf(init?.body ?? ''))
      return { status: 200, ok: true, headers: {}, text: '{"files":[]}' }
    },
  })
  const line = await hintLines(tested)
  const saved = tested.state.global.reading
  const read = tested.fakes.fs.read!
  let keyReads = 0
  tested.fakes.fs.read = async (path, ...rest) => {
    if (path === KEY_FILE) keyReads++
    return read(path, ...rest)
  }
  const posted = records.length
  for (let answer = 0; answer < 6; answer++) {
    pool.change({ ...following, now: `2026-10-15T15:3${answer}:00Z` })
    await hintLines(tested)
  }
  expect(tested.state.global.reading).toBe(saved)
  expect(records.length).toBe(posted)
  expect(keyReads).toBe(0)
  expect(await hintLines(tested)).toBe(line)
})

test('while cmod-claude-code draws the pool, oneclaude draws no pool line and no Accounts view', async () => {
  const { tested } = pooled(following, { loaded: ['cmod-claude-code'] })
  expect(await hintLines(tested)).toBe('')
  await tested.type('/accounts')
  await expect(tested.shown.view.lines()).rejects.toThrow()
})
