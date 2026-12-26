import { expect, setDefaultTimeout, test } from 'bun:test'
import { type HttpResponse } from '../node_modules/@cmodjs/core/mod.js'
import { LOCAL_POOL } from '../src/proxy.js'
import { KEY_FILE, addFilter, recording, stored, testOneclaude, textOf, type SentRecord } from './helpers.js'

// A slow machine fails no test: only one that hangs reaches this.
setDefaultTimeout(600_000)

test('each subagent the session starts reaches the pool with its type, so Usage names custom agents', async () => {
  const { tested, records } = recording()
  await tested.start()
  const id = await tested.startSubagent({ title: 'Review the diff', agentType: 'code-reviewer' })
  await tested.settle()
  expect(records.at(-1)?.record.agents).toEqual({ [id]: 'code-reviewer' })
})

test('after /clear, /resume or a fork the pool receives the record of the new session, with its filters', async () => {
  for (const source of ['clear', 'resume', 'fork'] as const) {
    const { tested, records } = recording(undefined, 'http://homeserver:8317')
    await addFilter(tested, { name: 'memory', url: 'http://127.0.0.1:4100/' })
    await tested.startSession({ source, id: `${source}-session` })
    await tested.settle()
    expect(records.at(-1)?.record).toEqual({ session: `${source}-session`, project: '/Users/turing/dotfiles', repository: 'dotfiles', agents: {}, filters: [{ name: 'memory', url: 'http://127.0.0.1:4100/' }] })
  }
})

test('a session that moves to another project tells the pool, and a cd inside the project sends nothing', async () => {
  const { tested, records } = recording()
  await tested.moveTo('/Users/turing/cmod')
  await tested.settle()
  expect(records.at(-1)?.record.project).toBe('/Users/turing/cmod')
  const sent = records.length
  await tested.moveTo('/Users/turing/cmod', '/Users/turing/cmod/src')
  await tested.settle()
  expect(records.length).toBe(sent)
})

test('a session in a subfolder or a worktree names its checkout and its repository, and one with no remote only its folder', async () => {
  const { tested, records } = recording()
  const places = {
    '/Users/turing/cmod/cli': { project: '/Users/turing/cmod', repository: 'cmod' },
    '/Users/turing/worktrees/speed': { project: '/Users/turing/worktrees/speed', repository: 'cmod' },
    '/Users/turing/sketches/logo': { project: '/Users/turing/sketches', repository: undefined },
    '/Users/turing/notes/drafts': { project: '/Users/turing/notes/drafts', repository: undefined },
  }
  for (const [folder, { project, repository }] of Object.entries(places)) {
    await tested.moveTo(folder)
    await tested.settle()
    expect(records.at(-1)?.record.project).toBe(project)
    expect(records.at(-1)?.record.repository).toBe(repository)
  }
})

test('a record the pool refuses is logged with the refusal', async () => {
  const { tested } = recording(() => ({ status: 403, ok: false, headers: {}, text: '{"error":"remote management disabled"}' }))
  await tested.start()
  await tested.settle()
  expect(tested.shown.debug.join('\n')).toContain('the proxy refused the record of session test-session with 403: {"error":"remote management disabled"}')
})

test('a record post still on its way holds back no record of the session /clear starts', async () => {
  const tested = testOneclaude({ files: stored('oneclaude'), projectRoot: '/Users/turing/dotfiles' })
  tested.fakes.clock.after = () => ({ cancel() {} })
  const sent: string[] = []
  tested.fakes.http.fetch = async (url, init) => {
    if (url !== `${LOCAL_POOL}/v0/management/plugins/oneclaude/session`) return { status: 404, ok: false, headers: {}, text: '' }
    sent.push((JSON.parse(textOf(init?.body ?? '{}')) as SentRecord).session)
    if (sent.length === 1) return new Promise<HttpResponse>(() => {})
    return { status: 200, ok: true, headers: {}, text: '{"status":"ok"}' }
  }
  await tested.start()
  await tested.startSession({ source: 'clear', id: 'cleared-session' })
  await tested.settle()
  expect(sent).toEqual(['test-session', 'cleared-session'])
})

test('records sent while a post is on its way go as one post of the newest record once it ends', async () => {
  const tested = testOneclaude({ files: stored('oneclaude'), projectRoot: '/Users/turing/dotfiles' })
  tested.fakes.clock.after = () => ({ cancel() {} })
  const sent: SentRecord[] = []
  let end: (error: Error) => void = () => {}
  tested.fakes.http.fetch = async (url, init) => {
    if (url !== `${LOCAL_POOL}/v0/management/plugins/oneclaude/session`) return { status: 404, ok: false, headers: {}, text: '' }
    sent.push(JSON.parse(textOf(init?.body ?? '{}')) as SentRecord)
    if (sent.length === 1) return new Promise<HttpResponse>((_resolve, reject) => {
      end = reject
    })
    return { status: 200, ok: true, headers: {}, text: '{"status":"ok"}' }
  }
  await tested.start()
  await tested.settle()
  const first = await tested.startSubagent({ title: 'Review', agentType: 'code-reviewer' })
  const second = await tested.startSubagent({ title: 'Explore', agentType: 'Explore' })
  await tested.settle()
  expect(sent.length).toBe(1)
  end(new Error('aborted: no complete answer within 30000ms'))
  await tested.settle()
  expect(sent.map((record) => record.agents)).toEqual([{}, { [first]: 'code-reviewer', [second]: 'Explore' }])
})

test('a record waits for a missing management key and goes once the key is entered', async () => {
  let key = ''
  const tested = testOneclaude({ projectRoot: '/Users/turing/dotfiles' })
  tested.fakes.fs.read = async (path) => {
    if (path === KEY_FILE) return key
    throw new Error(`ENOENT: ${path}`)
  }
  const retries: (() => unknown)[] = []
  tested.fakes.clock.after = (ms, fn) => {
    if (ms >= 1000) retries.push(fn)
    return { cancel() {} }
  }
  const sent: SentRecord[] = []
  tested.fakes.http.fetch = async (url, init) => {
    if (url === `${LOCAL_POOL}/v0/management/plugins/oneclaude/session`) sent.push(JSON.parse(textOf(init?.body ?? '{}')) as SentRecord)
    return { status: 200, ok: true, headers: {}, text: '{}' }
  }
  await tested.start()
  await tested.settle()
  expect(sent).toEqual([])
  await retries.shift()?.()
  await tested.settle()
  expect(sent).toEqual([])
  key = 'oneclaude'
  await retries.shift()?.()
  await tested.settle()
  expect(sent).toEqual([{ session: 'test-session', project: '/Users/turing/dotfiles', repository: 'dotfiles', agents: {}, filters: [] }])
})
