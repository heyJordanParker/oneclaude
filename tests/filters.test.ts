import { expect, setDefaultTimeout, test } from 'bun:test'
import { LOCAL_POOL } from '../src/proxy.js'
import { INSPECT, MEMORY, OK, REFUSED, addFilter, answerOf, comes, heldPool, rebuildTools, recording, refusing } from './helpers.js'

// A slow machine fails no test: only one that hangs reaches this.
setDefaultTimeout(600_000)

test('a session tells the pool its project as it starts, with no filters, so a mod that is gone leaves none behind', async () => {
  const { tested, records } = recording()
  await tested.start()
  await tested.settle()
  expect(records[0]).toEqual({ record: { session: 'test-session', project: '/Users/turing/dotfiles', agents: {}, filters: [] }, key: 'Bearer oneclaude' })
})

test('a session keeps its filters when oneclaude restarts, so the pool still runs them', async () => {
  const { tested, records } = recording(undefined, LOCAL_POOL, { filters: [{ name: 'memory', url: 'http://127.0.0.1:4100/' }] })
  await tested.start()
  await tested.settle()
  expect(records.at(-1)?.record.filters).toEqual([{ name: 'memory', url: 'http://127.0.0.1:4100/' }])
})

test('a kept filter whose mod no longer runs never reaches the pool', async () => {
  const { tested, records } = recording(undefined, LOCAL_POOL, { loaded: ['inspect'], filters: [{ name: 'memory', url: 'http://127.0.0.1:4100/' }, { name: 'inspect', url: 'unix:/tmp/inspect.sock' }] })
  await tested.start()
  await tested.settle()
  expect(records.at(-1)?.record.filters).toEqual([{ name: 'inspect', url: 'unix:/tmp/inspect.sock' }])
})

test('a filter a mod adds is kept with the session', async () => {
  const { tested } = recording()
  await addFilter(tested, { name: 'memory', url: 'http://127.0.0.1:4100/' })
  await tested.settle()
  expect(tested.state.session.filters).toEqual([{ name: 'memory', url: 'http://127.0.0.1:4100/' }])
})

test('a mod adds its filter to this session, and adding it again replaces it in its place', async () => {
  const { tested, records } = recording()
  expect(await addFilter(tested, { name: 'memory', url: 'http://127.0.0.1:4100/', responses: true, timeoutSeconds: 120 })).toEqual({ value: undefined })
  await addFilter(tested, { name: 'inspect', url: 'unix:/tmp/inspect.sock', observabilityMode: true })
  await addFilter(tested, { name: 'memory', url: 'http://127.0.0.1:4200/', responses: true, timeoutSeconds: 120, failOpen: true })
  expect(records.at(-1)?.record.filters).toEqual([
    { name: 'memory', url: 'http://127.0.0.1:4200/', responses: true, timeoutSeconds: 120, failOpen: true },
    { name: 'inspect', url: 'unix:/tmp/inspect.sock', observabilityMode: true },
  ])
  const sent = records.length
  await addFilter(tested, { name: 'inspect', url: 'unix:/tmp/inspect.sock', observabilityMode: true })
  expect(records.length).toBe(sent)
  await tested.fire('cmod.call', { to: 'oneclaude', method: 'removeFilter', input: { name: 'memory' } })
  expect(records.at(-1)?.record.filters).toEqual([{ name: 'inspect', url: 'unix:/tmp/inspect.sock', observabilityMode: true }])
})

test('a mod adds a filter by the cmod interface its program provides, with metadata for each call', async () => {
  const { tested, records } = recording()
  const filter = { name: 'memory', interface: 'memory/Filter', metadata: { history: 'h1' }, responses: true, timeoutSeconds: 120, failOpen: true }
  expect(await addFilter(tested, filter)).toEqual({ value: undefined })
  expect(records.at(-1)?.record.filters).toEqual([filter])
  const refusal = { deny: expect.stringContaining('needs a url or an interface, and not both') }
  expect(await addFilter(tested, { name: 'memory' })).toEqual(refusal)
  expect(await addFilter(tested, { name: 'memory', url: 'http://127.0.0.1:4100/', interface: 'memory/Filter' })).toEqual(refusal)
  expect(await addFilter(tested, { name: 'memory', interface: 'memory/Filter', metadata: ['h1'] })).toEqual({ deny: expect.stringContaining('metadata must be an object') })
  expect(records.at(-1)?.record.filters).toEqual([filter])
})

test('the pool\'s refusal of a filter reaches the mod that added it, and the record keeps the filters before it', async () => {
  const refusal = { status: 400, ok: false, headers: {}, text: '{"error":"the url of the memory filter must be an address on the machine the proxy runs on, as http://127.0.0.1:4100/ or unix:/path/to/socket"}' }
  const { tested, records } = recording((record) => (JSON.stringify(record.filters).includes('example.com') ? refusal : { status: 200, ok: true, headers: {}, text: '{}' }))
  expect(await addFilter(tested, { name: 'memory', url: 'https://example.com/filter' })).toEqual({ deny: expect.stringContaining('the url of the memory filter must be an address on the machine the proxy runs on') })
  expect(await addFilter(tested, { name: 'memory', url: 'http://127.0.0.1:4100/', timeoutSeconds: 300 })).toEqual({ deny: expect.stringContaining('from 1 to 120') })
  await addFilter(tested, { name: 'inspect', url: 'unix:/tmp/inspect.sock' })
  expect(records.at(-1)?.record.filters).toEqual([{ name: 'inspect', url: 'unix:/tmp/inspect.sock' }])
})

test('a filter added while the pool is down reaches it once it answers', async () => {
  let isUp = false
  const { tested, records } = recording(() => (isUp ? { status: 200, ok: true, headers: {}, text: '{}' } : new Error('connection refused')))
  const timers: (() => unknown)[] = []
  tested.fakes.clock.after = (ms, fn) => {
    if (ms === 1000) timers.push(fn)
    return { cancel() {} }
  }
  expect(await addFilter(tested, { name: 'memory', url: 'http://127.0.0.1:4100/' })).toEqual({ value: undefined })
  isUp = true
  await timers.shift()?.()
  await tested.settle()
  expect(records.at(-1)?.record.filters).toEqual([{ name: 'memory', url: 'http://127.0.0.1:4100/' }])
})

test('a filter reaches the pool while cmod never says whether cmod-claude-code runs', async () => {
  const { tested, records } = recording()
  const call = tested.fakes.cmod.call!
  tested.fakes.cmod.call = async (asked) => ((asked.input as { readonly name?: string } | undefined)?.name === 'cmod-claude-code' ? new Promise<never>(() => {}) : call(asked))
  expect(await addFilter(tested, MEMORY)).toEqual({ value: undefined })
  expect(records.at(-1)?.record.filters).toEqual([MEMORY])
})

test('a filter is saved before the pool answers and taken once it does, and the same call made meanwhile answers with the first', async () => {
  const { tested, pool, filters } = await heldPool()
  pool.held.shift()!(OK)
  await tested.settle()
  const first = answerOf(addFilter(tested, MEMORY))
  await comes(() => expect(pool.held).toHaveLength(1))
  expect(await filters.state()).toEqual({ saved: [MEMORY], taken: [] })
  expect(tested.state.session.filters).toEqual([MEMORY])
  const second = answerOf(addFilter(tested, MEMORY))
  await tested.settle()
  expect([first.value, second.value]).toEqual(['waiting', 'waiting'])
  pool.held.shift()!(OK)
  await comes(() => expect([first.value, second.value]).not.toContain('waiting'))
  expect([first.value, second.value]).toEqual([{ value: undefined }, { value: undefined }])
  expect(pool.records.map((record) => record.filters)).toEqual([[], [MEMORY]])
  expect(await filters.state()).toEqual({ saved: [MEMORY], taken: [MEMORY] })
  await comes(() => expect(pool.changes).toBe(2))
})

test('a filter saved when Claude Code quit reaches the pool as the session starts again', async () => {
  const { pool } = await heldPool({ filters: [MEMORY] })
  expect(pool.records.map((record) => record.filters)).toEqual([[MEMORY]])
})

test('of two filters added during one post, the pool\'s refusal of one rejects only its call, and the other stays', async () => {
  const { tested, pool, filters } = await heldPool()
  const good = answerOf(addFilter(tested, MEMORY))
  const bad = answerOf(addFilter(tested, REFUSED))
  await comes(async () => expect((await filters.state()).saved).toEqual([MEMORY, REFUSED]))
  pool.answer = refusing
  pool.held.shift()!(OK)
  await comes(() => expect([good.value, bad.value]).not.toContain('waiting'))
  expect(good.value).toEqual({ value: undefined })
  expect(bad.value).toEqual({ deny: expect.stringContaining('the url of the inspect filter is refused') })
  expect(await filters.state()).toEqual({ saved: [MEMORY], taken: [MEMORY] })
  expect(pool.records.at(-1)?.filters).toEqual([MEMORY])
})

test('a refused change of a filter puts back the form the pool took', async () => {
  const { tested, pool, filters } = await heldPool()
  pool.answer = refusing
  pool.held.shift()!(OK)
  await addFilter(tested, INSPECT)
  expect(await addFilter(tested, REFUSED)).toEqual({ deny: expect.stringContaining('is refused') })
  expect(await filters.state()).toEqual({ saved: [INSPECT], taken: [INSPECT] })
})

test('a refused filter saved before a restart leaves, and blocks none of the others', async () => {
  const { tested, pool, filters } = await heldPool({ filters: [REFUSED, MEMORY] })
  pool.answer = refusing
  pool.held.shift()!(refusing(pool.records[0]!))
  await comes(async () => expect(await filters.state()).toEqual({ saved: [MEMORY], taken: [MEMORY] }))
  expect(pool.records.at(-1)?.filters).toEqual([MEMORY])
})

test('a filter removed while its post is on its way is gone from the pool\'s last record', async () => {
  const { tested, pool, filters } = await heldPool()
  pool.held.shift()!(OK)
  await tested.settle()
  const added = answerOf(addFilter(tested, MEMORY))
  await comes(() => expect(pool.held).toHaveLength(1))
  const removed = answerOf(tested.fire('cmod.call', { to: 'oneclaude', method: 'removeFilter', input: { name: 'memory' } }))
  await comes(async () => expect((await filters.state()).saved).toEqual([]))
  pool.answer = () => OK
  pool.held.shift()!(OK)
  await comes(() => expect([added.value, removed.value]).not.toContain('waiting'))
  expect([added.value, removed.value]).toEqual([{ value: undefined }, { value: undefined }])
  expect(pool.records.at(-1)?.filters).toEqual([])
  expect(await filters.state()).toEqual({ saved: [], taken: [] })
})

test('a record the pool never answered goes again by itself after 1, 2, 4, 8, then every 16 seconds, until it is taken', async () => {
  const { tested, pool, filters } = await heldPool()
  pool.answer = () => OK
  pool.held.shift()!(OK)
  await tested.settle()
  pool.answer = () => new Error('aborted: no complete answer within 30000ms')
  expect(await addFilter(tested, MEMORY)).toEqual({ value: undefined })
  for (const ms of [1000, 2000, 4000, 8000, 16_000]) {
    expect(await filters.state()).toEqual({ saved: [MEMORY], taken: [] })
    const sent = pool.records.length
    pool.lapse(ms)
    await comes(() => expect(pool.records.length).toBe(sent + 1))
    await tested.settle()
  }
  pool.answer = () => OK
  pool.lapse(16_000)
  await comes(async () => expect(await filters.state()).toEqual({ saved: [MEMORY], taken: [MEMORY] }))
  await tested.settle()
  expect(pool.waits()).toEqual([])
})

test('a kept filter whose mod runs only after the session\'s first record reaches the pool by itself', async () => {
  let runs = false
  const { tested, pool, filters } = await heldPool({ filters: [MEMORY], runs: () => runs })
  pool.answer = () => OK
  pool.held.shift()!(OK)
  await comes(async () => expect(await filters.state()).toEqual({ saved: [MEMORY], taken: [] }))
  await tested.settle()
  runs = true
  pool.lapse(1000)
  await comes(async () => expect(await filters.state()).toEqual({ saved: [MEMORY], taken: [MEMORY] }))
})

test('a filter whose mod is turned off leaves the pool when Claude Code rebuilds its tools', async () => {
  let runs = true
  const { tested, pool } = await heldPool({ filters: [MEMORY], runs: () => runs })
  pool.answer = () => OK
  pool.held.shift()!(OK)
  await tested.settle()
  expect(pool.records.at(-1)?.filters).toEqual([MEMORY])
  runs = false
  await rebuildTools(tested)
  await comes(() => expect(pool.records.at(-1)?.filters).toEqual([]))
})

test('a restarted session knows what the pool took before it answers, and a fork knows nothing until its own record is taken', async () => {
  const { tested, pool, filters } = await heldPool({ filters: [MEMORY], taken: { pool: LOCAL_POOL, session: 'test-session', filters: [MEMORY] } })
  expect(await filters.state()).toEqual({ saved: [MEMORY], taken: [MEMORY] })
  await tested.startSession({ source: 'fork', id: 'forked-session' })
  await tested.settle()
  expect(await filters.state()).toEqual({ saved: [MEMORY], taken: [] })
  await comes(() => expect(pool.changes).toBe(1))
  await comes(() => expect(pool.held).toHaveLength(2))
  pool.held.at(-1)!(OK)
  await comes(async () => expect(await filters.state()).toEqual({ saved: [MEMORY], taken: [MEMORY] }))
  expect(tested.state.session.filters).toEqual([MEMORY])
})

test('a filter added before /clear is saved with the new session', async () => {
  const { tested, pool } = await heldPool()
  pool.answer = () => OK
  pool.held.shift()!(OK)
  await addFilter(tested, MEMORY)
  await tested.startSession({ source: 'clear', id: 'cleared-session' })
  await tested.settle()
  expect(tested.state.session.filters).toEqual([MEMORY])
  expect(tested.state.session.taken?.session).toBe('cleared-session')
})
