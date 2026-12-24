import { LOCAL_POOL } from './proxy.js'
import type { OneclaudeFilter } from '../types/index.js'

// pool is the address of the pool Claude Code uses, read at each request.
// keyAnswer is what the pool said of the management key the person entered.
// filters are the ones this session's mods added, and taken the ones in the
// last record the pool answered with 200, with the pool and the session of
// that record.
export type OneclaudeState = {
  memory: {
    pool: string
    keyAnswer: 'saved' | 'wrong' | 'unanswered' | null
  }
  session: {
    filters: readonly OneclaudeFilter[]
    taken: { readonly pool: string; readonly session: string; readonly filters: readonly OneclaudeFilter[] } | null
  }
}

export const initialState: OneclaudeState = {
  memory: { pool: LOCAL_POOL, keyAnswer: null },
  session: { filters: [], taken: null },
}
