import { mods, process, sessions, type Mod } from '../node_modules/@cmodjs/core/mod.js'
import type { OneclaudeFilter } from '../types/index.js'
import type { OneclaudeState } from './state.js'
import { keyOf, manage, poolOf } from './proxy.js'
import { retryOf } from './retry.js'

// A SessionRecord is what this session tells the pool about itself, from
// whichever machine it runs on: the checkout it runs in, the type of each
// subagent it started, and the filters its mods added, in order. Claude
// Code's requests name the session and the agent, but not the folder, nor a
// custom agent's type.
export type SessionRecord = {
  state(): { readonly saved: readonly OneclaudeFilter[]; readonly taken: readonly OneclaudeFilter[] }
  begin(): Promise<void>
  addFilter(input: OneclaudeFilter): Promise<void>
  removeFilter(input: { name: string }): Promise<void>
  addAgent(id: string, agentType: string): Promise<void>
  send(): Promise<void>
}

function checked(input: OneclaudeFilter): OneclaudeFilter {
  const { name, url, interface: provided, metadata, responses, timeoutSeconds, failOpen, observabilityMode } = input
  if (typeof name !== 'string' || name === '') throw new Error('a filter needs its mod\'s name')
  if (!url === !provided) throw new Error(`the ${name} filter needs a url or an interface, and not both`)
  if (metadata !== undefined && (provided === undefined || typeof metadata !== 'object' || metadata === null || Array.isArray(metadata))) throw new Error(`the ${name} filter's metadata must be an object, beside an interface`)
  if (timeoutSeconds !== undefined && (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > 120)) throw new Error(`the ${name} filter's timeoutSeconds must be a whole number from 1 to 120`)
  return {
    name,
    ...(provided === undefined ? { url } : { interface: provided, ...(metadata === undefined ? {} : { metadata }) }),
    ...(responses === true ? { responses } : {}),
    ...(timeoutSeconds === undefined ? {} : { timeoutSeconds }),
    ...(failOpen === true ? { failOpen } : {}),
    ...(observabilityMode === true ? { observabilityMode } : {}),
  } as OneclaudeFilter
}

// A Turn is one session's post under way: the filters it brings to the pool,
// and when it ends. next is the turn after it, which every send made meanwhile
// shares and which posts the record as it is when it starts.
type Turn = { readonly session: string; readonly wanted: readonly OneclaudeFilter[]; ended: Promise<void>; next?: Promise<void> }

function isSame(one: unknown, other: unknown): boolean {
  return JSON.stringify(one) === JSON.stringify(other)
}

function named(filters: readonly OneclaudeFilter[], name: string): OneclaudeFilter | undefined {
  return filters.find((filter) => filter.name === name)
}

// GIT_MS is how long Git may take to name a checkout before the record goes
// out without it.
const GIT_MS = 10_000

// A Place is where a session works: the checkout its folder is in, or the
// folder itself outside any, and the name of the repository that checkout is
// of, from its origin remote, as cmod names a session's repository.
type Place = { readonly project: string; readonly repository?: string }

// placeOf answers a folder's Place, so a project's worktrees and subfolders
// all count as that project. It asks Git once per folder, and again after a
// try Git gave no answer to.
function placeOf(mod: Mod<OneclaudeState>): (folder: string) => Promise<Place> {
  let known: { readonly folder: string; readonly place: Place } | undefined
  return async (folder) => {
    if (known?.folder === folder) return known.place
    const git = async (...args: string[]): Promise<string | undefined> => {
      const { exitCode, stdout } = await process.run(['git', ...args], { cwd: folder, timeoutMs: GIT_MS })
      return exitCode === 0 && stdout.trim() !== '' ? stdout.trim() : undefined
    }
    try {
      const [checkout, origin] = await Promise.all([git('rev-parse', '--show-toplevel'), git('config', '--get', 'remote.origin.url')])
      const repository = checkout === undefined ? undefined : /([^/:]+?)(?:\.git)?\/*$/.exec(origin ?? '')?.[1]
      const place = { project: checkout ?? folder, ...(repository === undefined ? {} : { repository }) }
      known = { folder, place }
      return place
    } catch (error) {
      mod.log(`Git did not name the checkout of ${folder}: ${String(error)}`)
      return { project: folder }
    }
  }
}

// recordOf keeps the session's filters in its session state from the moment a
// mod adds one, so they reach the pool through a stall, a quit, or a restart
// of oneclaude, and calls changed each time state() answers something else.
// It posts only the filters whose mod still runs, so a mod that is gone leaves
// no filter behind. Each send posts the whole record as it is, one post at a
// time per session, and a new session's record never waits on an older
// session's post. It posts nothing when the pool's last 200 answered that
// same record. A record the pool did not take goes again after the next of
// RETRY_MS, until it does. The plugin keeps the agents of the records before.
export function recordOf(mod: Mod<OneclaudeState>, changed: () => void): SessionRecord {
  let saved = mod.state.session.filters
  let agents: Readonly<Record<string, string>> = {}
  let confirmed: string | undefined
  let turn: Turn | undefined
  const place = placeOf(mod)
  // refused holds why the pool refused a filter, until a mod adds that name again.
  const refused = new Map<string, { readonly filter: OneclaudeFilter; readonly reason: string }>()

  // takenNow is what the pool took from this session. /clear, /resume and a
  // fork start a session the pool has taken nothing from.
  const takenNow = (): readonly OneclaudeFilter[] => {
    const { taken } = mod.state.session
    return taken?.session === sessions.current.id ? taken.filters : []
  }
  // state answers copies, because a value of mod.state is a proxy, and Claude
  // Code fails to copy one to the mod that asked.
  const state = () => JSON.parse(JSON.stringify({ saved, taken: takenNow() })) as ReturnType<SessionRecord['state']>
  let told = state()
  const tell = (): void => {
    const now = state()
    if (isSame(now, told)) return
    told = now
    changed()
  }
  const save = (next: readonly OneclaudeFilter[]): void => {
    if (isSame(next, saved)) return
    saved = next
    mod.state.session.filters = next
    tell()
  }
  const take = (taken: OneclaudeState['session']['taken']): void => {
    if (isSame(taken, mod.state.session.taken)) return
    mod.state.session.taken = taken
    tell()
  }
  // refuse puts a filter the pool refused back to the form the pool took, or
  // out of the record when it took none, unless a mod changed it meanwhile.
  const refuse = (filter: OneclaudeFilter, before: OneclaudeFilter | undefined, reason: string): void => {
    refused.set(filter.name, { filter, reason })
    if (!isSame(named(saved, filter.name), filter)) return
    save(saved.flatMap((each) => (each.name !== filter.name ? [each] : before === undefined ? [] : [before])))
  }

  // post answers whether the record is settled: the pool answered it with
  // every filter wanted, or its session ended meanwhile. A filter left out
  // because its mod does not run yet comes with a later try.
  const post = async (session: string, wanted: readonly OneclaudeFilter[]): Promise<boolean> => {
    const pool = await poolOf()
    if (sessions.current.id !== session) return true
    mod.state.memory.pool = pool
    if (mod.state.session.taken !== null && mod.state.session.taken.pool !== pool) take(null)
    const [{ project, repository }, ...running] = await Promise.all([place(sessions.current.project), ...wanted.map((filter) => mods.isLoaded(filter.name))])
    if (sessions.current.id !== session) return true
    const known = agents
    const bodyOf = (filters: readonly OneclaudeFilter[]): string => JSON.stringify({ session, project, repository, agents: known, filters })
    // tried posts the record with these filters. It answers the reason of a
    // refusal, 'taken', or nothing when the pool took and refused nothing, or
    // the session ended meanwhile.
    const tried = async (filters: readonly OneclaudeFilter[]): Promise<'taken' | { readonly refusal: string } | undefined> => {
      const body = bodyOf(filters)
      if (`${pool} ${body}` === confirmed) return 'taken'
      const key = await keyOf(mod)
      if (key === undefined) return undefined
      const response = await manage(mod, key, '/plugins/oneclaude/session', { method: 'POST', body })
      if (response !== undefined && !response.ok) mod.log(`the proxy refused the record of session ${session} with ${response.status}: ${response.text}`)
      if (response === undefined || sessions.current.id !== session) return undefined
      if (response.ok) {
        confirmed = `${pool} ${body}`
        take({ pool, session, filters })
        return 'taken'
      }
      return response.status === 400 ? { refusal: reasonOf(response.text) } : undefined
    }

    const all = wanted.filter((_, at) => running[at])
    const answer = await tried(all)
    if (answer === undefined) return sessions.current.id !== session
    if (answer === 'taken') return running.every(Boolean)
    // A 400 refuses the whole record. So the filters that differ from what the
    // pool took go one at a time, in order, onto the ones it took, and each
    // the pool refuses goes back alone. When none differs, the pool stopped
    // taking a filter it took before, and every one is tried.
    const took = takenNow()
    const isAsTaken = (filter: OneclaudeFilter): boolean => isSame(named(took, filter.name), filter)
    const base = all.every(isAsTaken) ? [] : took
    const differing = all.filter((filter) => !isSame(named(base, filter.name), filter))
    let forms = new Map(base.map((filter) => [filter.name, filter]))
    for (const filter of differing) {
      const trial = new Map(forms).set(filter.name, filter)
      const filters = all.flatMap(({ name }) => trial.get(name) ?? [])
      const answered = isSame(filters, all) ? answer : await tried(filters)
      if (answered === undefined) return sessions.current.id !== session
      if (answered === 'taken') forms = trial
      else refuse(filter, named(base, filter.name), answered.refusal)
    }
    const last = await tried(all.flatMap(({ name }) => forms.get(name) ?? []))
    return sessions.current.id !== session || (last !== undefined && running.every(Boolean))
  }

  const start = (session: string): Promise<void> => {
    const current: Turn = { session, wanted: saved, ended: Promise.resolve() }
    turn = current
    current.ended = post(session, saved)
      .catch((error: unknown) => {
        mod.log(`oneclaude could not post the record of session ${session}: ${String(error)}`)
        return false
      })
      .then((isSettled) => {
        if (turn === current && current.next === undefined) settled(isSettled)
      })
      .finally(() => {
        if (turn === current && current.next === undefined) turn = undefined
      })
    return current.ended
  }
  // send posts the record once the post under way ends, and ends when its own
  // post does.
  const send = (): Promise<void> => {
    const session = sessions.current.id
    if (turn?.session !== session) return start(session)
    const current = turn
    current.next ??= current.ended.then(() => (turn === current ? start(session) : undefined))
    return current.next
  }

  const settled = retryOf(mod, () => void send())

  return {
    state,
    // begin brings the filters to the session /clear, /resume or a fork
    // started, whose own state holds none of them yet.
    begin: async () => {
      if (!isSame(saved, mod.state.session.filters)) mod.state.session.filters = saved
      tell()
      await send()
    },
    addFilter: async (input) => {
      const filter = checked(input)
      const { name } = filter
      refused.delete(name)
      save(named(saved, name) === undefined ? [...saved, filter] : saved.map((each) => (each.name === name ? filter : each)))
      const isUnderWay = turn?.session === sessions.current.id && isSame(named(turn.wanted, name), filter)
      await (isUnderWay ? turn!.ended : send())
      const refusal = refused.get(name)
      if (refusal !== undefined && isSame(refusal.filter, filter)) throw new Error(refusal.reason)
    },
    removeFilter: async ({ name }) => {
      if (named(saved, name) === undefined) return
      save(saved.filter((filter) => filter.name !== name))
      await send()
    },
    addAgent: async (id, agentType) => {
      if (agents[id] === agentType) return
      agents = { ...agents, [id]: agentType }
      await send()
    },
    send,
  }
}

// reasonOf is the error the pool names in a refusal, or its whole text.
function reasonOf(text: string): string {
  try {
    return (JSON.parse(text) as { readonly error?: string }).error ?? text
  } catch {
    return text
  }
}
