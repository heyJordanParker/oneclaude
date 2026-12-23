import { BelowPrompt, type HttpOptions, type HttpResponse } from '../node_modules/@cmodjs/core/mod.js'
import { testMod } from '../node_modules/@cmodjs/core/testing.js'
import { drawWith, forClaudeCode } from '../node_modules/@cmodjs/core/ui/elements.js'
import { poolBar } from '../src/components/pool-bar.js'
import { oneclaude } from '../src/mod.js'
import { LOCAL_POOL, momentOf, until, type Shown } from '../src/status.js'
import type { OneclaudeState } from '../src/state.js'
import type { FiltersView, Status, Tokens, UsageRow, UsageTable } from '../types/index.js'

export const now = '2026-10-15T16:00:00Z'

export const status: Status = {
  version: '0.1.0',
  now,
  pool: { used: 0.58, even: 0.67, pace: -0.09, next_refill: '2026-10-17T16:00:00Z', refill_gain: 0.11, agents: 14, accounts: 3, known: 2, limit_reached: false },
  accounts: [
    { name: 'turing', auth_index: 't1', plan: 'default_claude_max_20x', known: true, used: 0.4, resets_at: '2026-10-21T16:00:00Z', projected: false, empty: false, signed_out: false, agents: { opus: 9, haiku: 2 }, limits: { opus: 19, sonnet: 19, haiku: 19, fable: 6 } },
    { name: 'lamport', auth_index: 'l1', known: true, used: 1, resets_at: '2026-10-15T19:00:00Z', projected: false, empty: true, signed_out: false, agents: {}, limits: { opus: 19, sonnet: 19, haiku: 19, fable: 6 } },
    { name: 'jarvis', auth_index: 'j1', known: false, used: 0, projected: false, empty: false, signed_out: false, agents: {}, limits: { opus: 19, sonnet: 19, haiku: 19, fable: 6 } },
  ],
  codex: [
    { name: 'ada', known: true, used: 0.3, resets_at: '2026-10-16T21:30:00Z', projected: false, empty: false },
  ],
  log: [
    { at: '2026-10-15T13:00:00Z', level: 'WARN', text: 'Anthropic rate limited turing (429).' },
    { at: '2026-10-15T15:30:00Z', level: 'INFO', text: "oneclaude cleared the proxy's blocks on lamport, set after a 404 for Opus 5.5." },
  ],
}

// testOneclaude tests the mod with its program faked, so the program job
// starts nothing and sets no timer of its own.
export function testOneclaude(options: Parameters<typeof testMod<OneclaudeState>>[1] = {}) {
  return testMod(oneclaude, { ...options, providers: [{ name: 'oneclaude/Pool', mod: 'oneclaude', program: 'oneclaude', methods: {} }] })
}

export const KEY_FILE = '/test/home/.local/share/cmod/data/oneclaude/management-key'

// stored is the management key oneclaude install or the key step stored.
export function stored(key: string): Record<string, string> {
  return { [KEY_FILE]: key }
}

// answering serves every request the mod makes: the status, and the proxy's
// credentials with cooldowns when given.
export function answering(response: Partial<HttpResponse> | Error, cooldowns: Readonly<Record<string, readonly object[]>> = {}) {
  const tested = testOneclaude({ files: stored('oneclaude') })
  tested.fakes.http.fetch = async (url) => {
    if (response instanceof Error) throw response
    if (url.endsWith('/auth-files')) {
      const files = Object.entries(cooldowns).map(([auth_index, list]) => ({ auth_index, provider: 'claude', cooldowns: list }))
      return { status: 200, ok: true, headers: {}, text: JSON.stringify({ files }) }
    }
    return { status: 200, ok: true, headers: {}, text: '', ...response }
  }
  return tested
}

// textOf is a body the mod sent, which is always text.
export function textOf(body: NonNullable<HttpOptions['body']>): string {
  if (typeof body !== 'string') throw new Error('the mod sent a body that is not text')
  return body
}

export async function hintLines(tested: ReturnType<typeof testMod>): Promise<string> {
  await tested.settle()
  return (await tested.lines(BelowPrompt)).join('\n')
}

export const BAR = /[█▏▎▍▌▋▊▉]/

export const since = `proxy unreachable since ${momentOf(now, new Date().toISOString())}`

export const answered = (text: object): HttpResponse => ({ status: 200, ok: true, headers: {}, text: JSON.stringify(text) })

// REDRAW_GAP_MS is the least time cmod 8.10 and later leaves between two
// redraws of a mod's parts.
export const REDRAW_GAP_MS = 100

// pooled starts the mod against a pool whose status.json answer the test
// changes, as the plugin answers it: an ask after the change the pool's
// status holds waits until change answers it, and any other ask gets the
// answer at once. Every other address answers other. asked keeps the change
// each status.json ask named after, or null, and devices the machine it
// named, and timers the length of each wait the mod started on its clock.
// lapse ends every wait of ms. cmod's own gap between two redraws of the mod,
// REDRAW_GAP_MS, ends at once, so the line shows each change as it lands.
export function pooled(answer: Status | Error | Promise<HttpResponse>, options: { readonly files?: Record<string, string>; readonly state?: { readonly global: OneclaudeState['global'] }; readonly other?: (url: string, init?: HttpOptions) => HttpResponse | Promise<HttpResponse>; readonly loaded?: readonly string[] } = {}) {
  const dependencies = Object.fromEntries((options.loaded ?? []).map((name) => [name, {}])) as never
  const tested = testOneclaude({ files: options.files ?? {}, dependencies, ...(options.state === undefined ? {} : { state: options.state }) })
  const waits: { readonly ms: number; readonly fn: () => unknown }[] = []
  const held: ((response: HttpResponse) => void)[] = []
  const pool = {
    answer,
    asked: [] as (string | null)[],
    devices: [] as (string | null)[],
    timers: [] as number[],
    lapse(ms: number): void {
      for (const wait of waits.filter((each) => each.ms === ms)) {
        waits.splice(waits.indexOf(wait), 1)
        void wait.fn()
      }
    },
    change(next: Status): void {
      pool.answer = next
      for (const answer of held.splice(0)) answer(answered(next))
    },
  }
  tested.fakes.clock.after = (ms, fn) => {
    if (ms === REDRAW_GAP_MS || ms === 0) {
      void Promise.resolve().then(fn)
      return { cancel() {} }
    }
    const wait = { ms, fn }
    waits.push(wait)
    pool.timers.push(ms)
    return {
      cancel() {
        if (waits.includes(wait)) waits.splice(waits.indexOf(wait), 1)
      },
    }
  }
  tested.fakes.http.fetch = async (url, init) => {
    if (!url.includes('/status.json')) return (options.other ?? (() => ({ status: 200, ok: true, headers: {}, text: '{"files":[]}' })))(url, init)
    const query = new URL(url).searchParams
    pool.asked.push(query.get('after'))
    pool.devices.push(query.get('device'))
    const current = pool.answer
    if (current instanceof Error) throw current
    if (current instanceof Promise) return current
    if (current.change !== undefined && query.get('after') === String(current.change)) return new Promise<HttpResponse>((resolve) => held.push(resolve))
    return answered(current)
  }
  return { tested, pool }
}

// following is a status of a plugin that counts its changes: change 1 of
// the status and of the blocks, its answer due within 25 seconds.
export const following: Status = { ...status, change: 1, blocks_change: 1, answers_within_ms: 25_000 }

// ranOn answers uname with system and records each program the mod runs.
export const ranOn = (system: string, ran: (readonly string[])[]) => async (argv: readonly string[]) => (ran.push(argv), { exitCode: 0, stdout: argv[0] === 'uname' ? `${system}\n` : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false })

export const signedIn = (page: string): string => `${LOCAL_POOL}/v0/resource/plugins/oneclaude/dashboard#key=oneclaude&page=${encodeURIComponent(page)}`

// sentKeys starts the mod holding the stored key, if any, against a pool
// that answers the management API with answer, and answers the keys the mod
// sent to the management API, then what the key file holds.
export async function sentKeys(key: string | undefined, answer = 200): Promise<{ readonly sent: readonly (string | undefined)[]; readonly file: string | undefined }> {
  const tested = testOneclaude({ files: key === undefined ? {} : stored(key) })
  const sent: (string | undefined)[] = []
  tested.fakes.http.fetch = async (url, init) => {
    if (url.includes('/v0/management/')) {
      sent.push(init?.headers?.['Authorization'])
      return { status: answer, ok: answer === 200, headers: {}, text: answer !== 200 ? '{"error":"invalid management key"}' : url.endsWith('/auth-files') ? '{"files":[]}' : '{}' }
    }
    return { status: 200, ok: true, headers: {}, text: JSON.stringify(status) }
  }
  await hintLines(tested)
  const writes = tested.calls.filter(({ call, args }) => call === 'fs.write' && args[0] === KEY_FILE)
  return { sent, file: writes.at(-1)?.args[1] as string | undefined }
}

// settingsUpdates is every settings change the mod asked cmod to make.
export function settingsUpdates(tested: ReturnType<typeof testMod>): unknown[] {
  return tested.calls.flatMap(({ call, args }) => {
    const [request] = args as [{ method?: string; input?: { values?: unknown } }]
    return call === 'cmod.call' && request.method === 'updateSettings' ? [request.input?.values] : []
  })
}

export const BLOCKS_FILE = '/test/home/.local/share/cmod/data/oneclaude/blocks.json'

// blocksFile is blocks.json as a session wrote it at the pool's blocks
// change, with one block no rate limit explains.
export function blocksFile(change: number): string {
  return JSON.stringify({ change, blocks: { t1: [{ model: 'claude-opus-5-5', until: '2026-10-15T20:50:00Z', reason: 'not_found' }] } })
}

// readingBlocks starts the mod with blocks.json of blocks change 1 in its
// data folder, and counts the mod's requests for the proxy's blocks, which
// hold none.
export function readingBlocks(first: Status) {
  const reads = { count: 0 }
  const { tested, pool } = pooled(first, {
    files: { ...stored('oneclaude'), [BLOCKS_FILE]: blocksFile(1) },
    other: (url) => {
      if (url.endsWith('/auth-files')) reads.count++
      return { status: 200, ok: true, headers: {}, text: '{"files":[]}' }
    },
  })
  return { tested, pool, reads }
}

// Drawn is a Text as cmod's terminal drawing hands it to Claude Code.
export type Drawn = { readonly color?: string; readonly backgroundColor?: string; readonly children?: string | readonly Drawn[] }

export type BarCell = { readonly text: string; readonly color?: string; readonly background?: string }

export function cellsOf(drawn: Drawn): BarCell[] {
  const { children, color, backgroundColor } = drawn
  if (typeof children === 'string') return [...children].map((text) => ({ text, color, ...(backgroundColor === undefined ? {} : { background: backgroundColor }) }))
  return (children ?? []).flatMap(cellsOf)
}

// terminalBar draws a bar as Claude Code's terminal does, one cell per
// column, in a terminal whose font has the rounded ends or one without.
export function terminalBar(shown: Shown, hasNerdFont = true): BarCell[] {
  const table = forClaudeCode({ Text: (props: Drawn) => props } as unknown as Parameters<typeof drawWith>[0], 'terminal', () => undefined, { hasNerdFont })
  return cellsOf(drawWith(table, () => poolBar(shown)) as unknown as Drawn)
}

export const colorsOf = (cells: readonly BarCell[]): (string | undefined)[] => cells.map((cell) => cell.color)

export const repeated = <Value,>(value: Value, count: number): Value[] => Array.from({ length: count }, () => value)

export const OPUS = { input: 4, output: 20, cache_write: 8, cache_read: 0.2 }

// row is a Usage row the plugin would send for these tokens of Opus 5.5.
export function row(key: string, label: string, tokens: Tokens): UsageRow {
  return {
    key,
    label,
    tokens,
    cost: { input: tokens.input * OPUS.input / 1e6, output: tokens.output * OPUS.output / 1e6, cache_write: tokens.cache_write * OPUS.cache_write / 1e6, cache_read: tokens.cache_read * OPUS.cache_read / 1e6 },
  }
}

export const NONE = { input: 0, output: 0, cache_write: 0, cache_read: 0 }

export const chartDays = Array.from({ length: 30 }, (_, index) => {
  const day = new Date(Date.UTC(2026, 8, 16 + index)).toISOString().slice(0, 10)
  const spent: Record<string, Tokens> = { '2026-10-03': { ...NONE, output: 1_000_000 }, '2026-10-14': { input: 1_000_000, output: 100_000, cache_write: 1_000_000, cache_read: 20_000_000 }, '2026-10-15': { input: 2, output: 254, cache_write: 87_088, cache_read: 1_000_000 } }
  return { day, rows: spent[day] === undefined ? [] : [row('turing', 'turing', spent[day]!)] }
})

export function table(rows: readonly UsageRow[], total: string): UsageTable {
  const sum = (kind: keyof Tokens, of: 'tokens' | 'cost'): number => rows.reduce((all, each) => all + each[of][kind], 0)
  const kinds = (of: 'tokens' | 'cost'): Tokens => ({ input: sum('input', of), output: sum('output', of), cache_write: sum('cache_write', of), cache_read: sum('cache_read', of) })
  return { today: '2026-10-15', rows, total: { key: '', label: total, tokens: kinds('tokens'), cost: kinds('cost') }, days: chartDays }
}

export const tables: Record<string, UsageTable> = {
  'month account': table([row('turing', 'turing', { input: 2, output: 254, cache_write: 87_088, cache_read: 0 }), row('lamport', 'lamport', { ...NONE, cache_read: 500_000 }), row('jarvis', 'jarvis', NONE)], 'All accounts'),
  'today time': table([row('2026-10-15 17', '17:00', { ...NONE, output: 10_000 }), row('2026-10-15 09', '09:00', { ...NONE, output: 30_000 })], 'All hours'),
  'month time': table([row('2026-10-15', 'Oct 15', { input: 2, output: 254, cache_write: 87_088, cache_read: 1_000_000 }), row('2026-10-14', 'Oct 14', { input: 1_000_000, output: 100_000, cache_write: 1_000_000, cache_read: 20_000_000 }), row('2026-10-03', 'Oct 3', { ...NONE, output: 1_000_000 })], 'All days'),
  'month agent': table([row('explorer', 'explorer', { ...NONE, output: 1_000_000 }), row('', 'Not recorded', { ...NONE, cache_write: 1_000_000, input: 100_000 }), row('main', 'Main sessions', { input: 2, output: 254, cache_write: 87_088, cache_read: 1_000_000 })], 'All agents'),
  'month project': table([row('dotfiles', 'dotfiles', { ...NONE, output: 40_000 })], 'All projects'),
  'month model': table([row('claude-opus-5-5', 'Opus 5.5', { ...NONE, output: 1_950_000 })], 'All models'),
}

// withUsage answers the status, and each Usage table the plugin would serve,
// and keeps every Usage address the mod asked for.
export function withUsage() {
  const tested = testOneclaude()
  const asked: string[] = []
  tested.fakes.http.fetch = async (url) => {
    if (!url.includes('usage.json')) return { status: 200, ok: true, headers: {}, text: JSON.stringify(status) }
    asked.push(url)
    const query = new URL(url).searchParams
    const answer = tables[`${query.get('period')} ${query.get('by')}`]
    return answer === undefined ? { status: 404, ok: false, headers: {}, text: '' } : { status: 200, ok: true, headers: {}, text: JSON.stringify(answer) }
  }
  return { tested, asked }
}

// usagePane opens the page in a Sidebar wide enough for every Usage column.
export async function usagePane(tested: ReturnType<typeof testMod>): Promise<string> {
  if ((await tested.shown.view.lines().catch(() => null)) === null) await tested.type('/accounts')
  return (await tested.shown.view.lines({ columns: 110 })).map((line) => line.trimEnd()).join('\n')
}

export type SentRecord = { readonly session: string; readonly project: string; readonly agents: Readonly<Record<string, string>>; readonly filters: readonly object[] }

// recording starts the mod against a pool, the local one unless given, that
// answers each session record with answer, and keeps every record the mod
// sent, with the key it sent. Nothing answers at any other address.
export function recording(answer: (record: SentRecord) => HttpResponse | Error = () => ({ status: 200, ok: true, headers: {}, text: '{"status":"ok"}' }), pool = LOCAL_POOL, start: { readonly loaded?: readonly string[]; readonly filters?: readonly object[] } = {}) {
  const loaded = Object.fromEntries((start.loaded ?? ['memory', 'inspect']).map((name) => [name, {}]))
  const tested = testOneclaude({ files: stored('oneclaude'), projectRoot: '/Users/turing/dotfiles', dependencies: loaded as never, state: { session: { filters: (start.filters ?? []) as never } } })
  if (pool !== LOCAL_POOL) tested.fakes.settings.read = async () => ({ env: { ANTHROPIC_BASE_URL: pool } })
  const records: { record: SentRecord; key?: string }[] = []
  tested.fakes.http.fetch = async (url, init) => {
    if (!url.startsWith(pool)) throw new Error('connection refused')
    if (url === `${pool}/v0/management/plugins/oneclaude/session`) {
      const record = JSON.parse(textOf(init?.body ?? '{}')) as SentRecord
      records.push({ record, key: init?.headers?.['Authorization'] })
      const response = answer(record)
      if (response instanceof Error) throw response
      return response
    }
    return { status: 200, ok: true, headers: {}, text: url.endsWith('/auth-files') ? '{"files":[]}' : JSON.stringify(status) }
  }
  return { tested, records }
}

export async function addFilter(tested: ReturnType<typeof testMod>, input: object): Promise<unknown> {
  return tested.fire('cmod.call', { to: 'oneclaude', method: 'addFilter', input })
}

export const OK: HttpResponse = { status: 200, ok: true, headers: {}, text: '{"status":"ok"}' }

export const MEMORY = { name: 'memory', url: 'http://127.0.0.1:4100/' }

export const INSPECT = { name: 'inspect', url: 'unix:/tmp/inspect.sock' }

export const REFUSED = { name: 'inspect', url: 'https://example.com/' }

// heldPool starts the mod against a pool that answers each session record
// when the test says so, or at once by answer, and each status once a change
// of it is asked for. It counts the Changes oneclaude/Filters told.
export async function heldPool(start: { readonly filters?: readonly object[]; readonly taken?: object; readonly loaded?: readonly string[] } = {}) {
  const loaded = Object.fromEntries((start.loaded ?? ['memory', 'inspect']).map((name) => [name, {}]))
  const tested = testOneclaude({ files: stored('oneclaude'), projectRoot: '/Users/turing/dotfiles', dependencies: loaded as never, state: { session: { filters: (start.filters ?? []) as never, taken: (start.taken ?? null) as never } } })
  const pool = {
    records: [] as SentRecord[],
    answer: undefined as ((record: SentRecord) => HttpResponse | Error) | undefined,
    held: [] as ((response: HttpResponse | Error) => void)[],
    statuses: [] as ((response: HttpResponse | Error) => void)[],
    changes: 0,
  }
  tested.fakes.clock.after = (ms, fn) => {
    if (ms === REDRAW_GAP_MS || ms === 0) void Promise.resolve().then(fn)
    return { cancel() {} }
  }
  const later = (waits: ((response: HttpResponse | Error) => void)[]) => new Promise<HttpResponse>((resolve, reject) => {
    waits.push((response) => (response instanceof Error ? reject(response) : resolve(response)))
  })
  tested.fakes.http.fetch = async (url, init) => {
    if (url.includes('/status.json')) return later(pool.statuses)
    if (!url.endsWith('/oneclaude/session')) return { ...OK, text: '{"files":[]}' }
    const record = JSON.parse(textOf(init?.body ?? '{}')) as SentRecord
    pool.records.push(record)
    if (pool.answer === undefined) return later(pool.held)
    const response = pool.answer(record)
    if (response instanceof Error) throw response
    return response
  }
  const call = tested.fakes.cmod.call!
  tested.fakes.cmod.call = async (asked) => {
    if (asked.method === 'cmod:tellProvided' && (asked.input as { readonly interface: string }).interface === 'oneclaude/Filters') pool.changes += 1
    return call(asked)
  }
  await tested.start()
  await tested.settle()
  // providers() asks as the mod whose code ran last, and an earlier test's
  // timer can make that another test's mod. So the test calls this mod itself,
  // as another mod's providers() does, and copies the answer as Claude Code
  // does between two mods, which fails on a value of mod.state.
  const filters = {
    state: async (): Promise<FiltersView> => structuredClone(((await tested.fire('cmod.call', { to: 'oneclaude', caller: 'memory', method: 'cmod:provided', input: { interface: 'oneclaude/Filters', method: 'state', args: [] } } as never)) as { readonly value: FiltersView }).value),
  }
  return { tested, pool, filters }
}

// comes waits until check passes, because a call can reach the mod after
// settle ends, and fails as check does when it has not passed in a minute.
export async function comes(check: () => unknown): Promise<void> {
  for (const end = Date.now() + 60_000; Date.now() < end;) {
    try {
      await check()
      return
    } catch {
      await new Promise((resolve) => setImmediate(resolve))
    }
  }
  await check()
}

// answerOf notes when a call answered, so a test sees that it still waits.
export function answerOf(call: Promise<unknown>): { value: unknown } {
  const answer = { value: 'waiting' as unknown }
  void call.then((value) => {
    answer.value = value
  })
  return answer
}

export const refusing = (record: SentRecord): HttpResponse => (JSON.stringify(record.filters).includes('example.com') ? { status: 400, ok: false, headers: {}, text: '{"error":"the url of the inspect filter is refused"}' } : OK)
