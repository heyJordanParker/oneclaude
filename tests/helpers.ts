import { type HttpOptions, type HttpResponse } from '../node_modules/@cmodjs/core/mod.js'
import { testMod } from '../node_modules/@cmodjs/core/testing.js'
import { claudeCodeOf } from '../node_modules/@cmodjs/core/testing/claude-code.js'
import { oneclaude } from '../src/mod.js'
import { LOCAL_POOL } from '../src/proxy.js'
import type { OneclaudeState } from '../src/state.js'
import type { FiltersView } from '../types/index.js'

// CHECKOUTS are the folders the fake Git holds a checkout in, each with its
// origin remote. The last one is a repository with no remote.
const CHECKOUTS: Readonly<Record<string, string>> = {
  '/Users/turing/dotfiles': 'git@github.com:turing/dotfiles.git',
  '/Users/turing/cmod': 'https://github.com/turing/cmod',
  '/Users/turing/worktrees/speed': 'https://github.com/turing/cmod',
  '/Users/turing/sketches': '',
}

// testOneclaude tests the mod with its program faked, so the program job
// starts nothing and sets no timer of its own.
export function testOneclaude(options: Parameters<typeof testMod<OneclaudeState>>[1] = {}) {
  const tested = testMod(oneclaude, { ...options, providers: [{ name: 'oneclaude/Pool', mod: 'oneclaude', program: 'oneclaude', methods: {} }] })
  tested.fakes.process.run = async (argv, { cwd = '' } = {}) => {
    const [checkout, origin = ''] = Object.entries(CHECKOUTS).find(([each]) => cwd === each || cwd.startsWith(`${each}/`)) ?? []
    const answers: Readonly<Record<string, string | undefined>> = { 'git rev-parse --show-toplevel': checkout ?? '', 'git config --get remote.origin.url': origin }
    const answer = answers[argv.join(' ')]
    if (answer === undefined) throw new Error(`no program answers ${argv.join(' ')}`)
    return { exitCode: answer === '' ? 1 : 0, stdout: answer === '' ? '' : `${answer}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
  }
  return tested
}

export const KEY_FILE = '/test/home/.local/share/cmod/data/oneclaude/management-key'

// stored is the management key oneclaude install or the key step stored.
export function stored(key: string): Record<string, string> {
  return { [KEY_FILE]: key }
}

// textOf is a body the mod sent, which is always text.
export function textOf(body: NonNullable<HttpOptions['body']>): string {
  if (typeof body !== 'string') throw new Error('the mod sent a body that is not text')
  return body
}

// sentKeys starts the mod holding the stored key, if any, against a pool
// that answers the management API with answer, and answers the keys the mod
// sent to the management API, then what the key file holds.
export async function sentKeys(key: string | undefined, answer = 200): Promise<{ readonly sent: readonly (string | undefined)[]; readonly file: string | undefined }> {
  const tested = testOneclaude({ files: key === undefined ? {} : stored(key) })
  const sent: (string | undefined)[] = []
  tested.fakes.http.fetch = async (url, init) => {
    if (url.includes('/v0/management/')) {
      sent.push(init?.headers?.['Authorization'])
      return { status: answer, ok: answer === 200, headers: {}, text: answer !== 200 ? '{"error":"invalid management key"}' : '{}' }
    }
    return { status: 200, ok: true, headers: {}, text: '{}' }
  }
  await tested.start()
  await tested.settle()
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

export type SentRecord = { readonly session: string; readonly project: string; readonly repository?: string; readonly agents: Readonly<Record<string, string>>; readonly filters: readonly object[] }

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
    return { status: 200, ok: true, headers: {}, text: '{}' }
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
// when the test says so, or at once by answer. lapse ends every wait of ms the
// mod started, and waits lists the ones still running. It counts the Changes oneclaude/Filters told.
export async function heldPool(start: { readonly filters?: readonly object[]; readonly taken?: object; readonly runs?: () => boolean } = {}) {
  const loaded = Object.fromEntries(['memory', 'inspect'].map((name) => [name, {}]))
  const tested = testOneclaude({ files: stored('oneclaude'), projectRoot: '/Users/turing/dotfiles', dependencies: loaded as never, state: { session: { filters: (start.filters ?? []) as never, taken: (start.taken ?? null) as never } } })
  tested.fakes.settings.read = async () => ({ env: { ANTHROPIC_BASE_URL: LOCAL_POOL } })
  const waits: { readonly ms: number; readonly fn: () => unknown }[] = []
  const pool = {
    records: [] as SentRecord[],
    answer: undefined as ((record: SentRecord) => HttpResponse | Error) | undefined,
    held: [] as ((response: HttpResponse | Error) => void)[],
    changes: 0,
    waits: (): readonly number[] => waits.map(({ ms }) => ms),
    lapse(ms: number): void {
      for (const wait of waits.filter((each) => each.ms === ms)) {
        waits.splice(waits.indexOf(wait), 1)
        void wait.fn()
      }
    },
  }
  tested.fakes.clock.after = (ms, fn) => {
    if (ms < 1000) {
      void Promise.resolve().then(fn)
      return { cancel() {} }
    }
    const wait = { ms, fn }
    waits.push(wait)
    return {
      cancel() {
        if (waits.includes(wait)) waits.splice(waits.indexOf(wait), 1)
      },
    }
  }
  const later = (waits: ((response: HttpResponse | Error) => void)[]) => new Promise<HttpResponse>((resolve, reject) => {
    waits.push((response) => (response instanceof Error ? reject(response) : resolve(response)))
  })
  tested.fakes.http.fetch = async (url, init) => {
    if (!url.endsWith('/oneclaude/session')) return OK
    const record = JSON.parse(textOf(init?.body ?? '{}')) as SentRecord
    pool.records.push(record)
    if (pool.answer === undefined) return later(pool.held)
    const response = pool.answer(record)
    if (response instanceof Error) throw response
    return response
  }
  const call = tested.fakes.cmod.call!
  tested.fakes.cmod.call = async (asked) => {
    if (start.runs !== undefined && (asked.input as { readonly name?: string } | undefined)?.name === 'memory') return start.runs()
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

// rebuildTools rebuilds Claude Code's tools, as it does when a plugin is
// turned on or off.
export async function rebuildTools(tested: ReturnType<typeof testMod>): Promise<void> {
  await claudeCodeOf(tested).fire('tool.list', {} as never, [] as never)
}

export async function editSettings(tested: ReturnType<typeof testMod>): Promise<void> {
  await claudeCodeOf(tested).fire('ConfigChange', { source: 'user_settings', file_path: '/test/home/.claude/settings.json' } as never)
}
