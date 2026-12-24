import { fs, http, settings, type HttpResponse, type Mod } from '../node_modules/@cmodjs/core/mod.js'
import type { OneclaudeState } from './state.js'

// LOCAL_POOL is the pool oneclaude installs on this machine, where it points
// Claude Code when nothing else is set.
export const LOCAL_POOL = 'http://127.0.0.1:8317'

// baseUrlOf is the proxy Claude Code's user settings send it to, if any.
export async function baseUrlOf(): Promise<unknown> {
  const env = (await settings.user.read())['env']
  return typeof env === 'object' && env !== null ? (env as Record<string, unknown>)['ANTHROPIC_BASE_URL'] : undefined
}

// poolOf is the pool Claude Code uses, on this machine or another.
export async function poolOf(): Promise<string> {
  const base = await baseUrlOf()
  return typeof base === 'string' && base !== '' ? base.replace(/\/+$/, '') : LOCAL_POOL
}

// KEY is the file in the mod's data folder that holds the proxy's management
// key, written by oneclaude install or the management-key step once the proxy
// took it. The proxy bans an address for 30 minutes after 5 refused keys, so
// the mod sends no other key, and empties the file at a refusal.
const KEY = 'management-key'

export async function keyOf(mod: Mod<OneclaudeState>): Promise<string | undefined> {
  const key = await fs.read(`${mod.dataFolder}/${KEY}`).then((text) => text.trim(), () => '')
  return key === '' ? undefined : key
}

export async function saveKey(mod: Mod<OneclaudeState>, key: string): Promise<void> {
  await fs.write(`${mod.dataFolder}/${KEY}`, key)
}

// manage sends a request to the pool's management API with key, and answers
// nothing when the pool gives no answer. Claude Code ends every request a mod
// fetches within 30 seconds.
export async function manage(mod: Mod<OneclaudeState>, key: string, path: string, init: { readonly method?: string; readonly body?: string } = {}): Promise<HttpResponse | undefined> {
  const headers = { Authorization: `Bearer ${key}`, ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }) }
  const pool = mod.state.memory.pool
  const response = await http.fetch(`${pool}/v0/management${path}`, { ...init, headers }).catch((error: unknown) => {
    mod.log(`${pool} gave no answer to ${path}: ${String(error)}`)
    return undefined
  })
  if (response?.status === 401) await saveKey(mod, '')
  return response
}
