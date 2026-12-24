import { expect, setDefaultTimeout, test } from 'bun:test'
import { LOCAL_POOL } from '../src/proxy.js'
import { editSettings, recording, sentKeys, settingsUpdates, stored, testOneclaude } from './helpers.js'

// A slow machine fails no test: only one that hangs reaches this.
setDefaultTimeout(600_000)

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

test('a new install points Claude Code at the proxy once the proxy answers, and only that setting', async () => {
  let isUp = false
  const waits: { readonly ms: number; readonly fn: () => unknown }[] = []
  const tested = testOneclaude()
  tested.fakes.clock.after = (ms, fn) => {
    waits.push({ ms, fn })
    return { cancel() {} }
  }
  const asked: string[] = []
  tested.fakes.http.fetch = async (url) => {
    asked.push(url)
    if (!isUp) throw new Error('connection refused')
    return { status: 200, ok: true, headers: {}, text: '{}' }
  }
  await tested.start()
  await tested.settle()
  expect(settingsUpdates(tested)).toEqual([])
  isUp = true
  for (const { fn } of waits.splice(0).filter(({ ms }) => ms === 1000)) await fn()
  await tested.settle()
  expect(settingsUpdates(tested)).toEqual([{ env: { ANTHROPIC_BASE_URL: LOCAL_POOL } }])
  expect(asked).toHaveLength(2)
})

test('a session of a set up computer asks the proxy for no usage, and leaves its setting', async () => {
  const tested = testOneclaude({ files: stored('oneclaude') })
  tested.fakes.settings.read = async () => ({ env: { ANTHROPIC_BASE_URL: 'http://homeserver:8317/' } })
  const asked: string[] = []
  tested.fakes.http.fetch = async (url) => {
    asked.push(url)
    return { status: 200, ok: true, headers: {}, text: '{}' }
  }
  await tested.start()
  await tested.settle()
  expect(asked).toEqual(['http://homeserver:8317/v0/management/plugins/oneclaude/session'])
  expect(settingsUpdates(tested)).toEqual([])
})

test('a session whose settings name another proxy sends that proxy its record', async () => {
  const { tested, records } = recording()
  await tested.start()
  await tested.settle()
  expect(records).toHaveLength(1)
  const asked: string[] = []
  tested.fakes.settings.read = async () => ({ env: { ANTHROPIC_BASE_URL: 'http://homeserver:8317' } })
  tested.fakes.http.fetch = async (url) => {
    asked.push(url)
    return { status: 200, ok: true, headers: {}, text: '{}' }
  }
  await editSettings(tested)
  await tested.settle()
  expect(asked).toEqual(['http://homeserver:8317/v0/management/plugins/oneclaude/session'])
})
