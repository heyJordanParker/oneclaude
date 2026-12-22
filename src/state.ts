import { LOCAL_POOL, type Shown } from './status.js'
import type { Line } from './components/pool-line.js'
import type { Breakdown, OneclaudeFilter, Period, Problem, Reading, Units, UsageTable } from '../types/index.js'

// UsageView is what the Usage table shows: its period, its breakdown, and
// whether its cells are dollars or tokens.
export type UsageView = { readonly period: Period; readonly by: Breakdown; readonly units: Units }

// pool is the address of the pool Claude Code uses, read at each status ask.
// reading is the status this session shows, and global.reading the last one
// any session showed, which cmod loads before setup so the first draw has it.
// problem is why the latest read brought none. line is what the pool line draws
// from them, assigned only when it changes. isConfirming is true while the Usage section
// asks the person to confirm sending the optimize prompt to their session,
// and resetting the name of the account whose reset it asks them to confirm.
// keyAnswer is what the pool said of the management key the person entered.
// filters are the ones this session's mods added, and taken the ones in the
// last record the pool answered with 200, with the pool and the session of
// that record.
export type OneclaudeState = {
  memory: {
    pool: string
    reading: Reading | null
    problem: Problem | null
    line: Line
    isOpen: boolean
    shown: Readonly<Record<string, Shown>>
    usage: UsageView
    table: UsageTable | null
    isConfirming: boolean
    resetting: string | null
    keyAnswer: 'saved' | 'wrong' | 'unanswered' | null
  }
  session: {
    filters: readonly OneclaudeFilter[]
    taken: { readonly pool: string; readonly session: string; readonly filters: readonly OneclaudeFilter[] } | null
  }
  global: { reading: Reading | null }
}

export const initialState: OneclaudeState = {
  memory: { pool: LOCAL_POOL, reading: null, problem: null, line: { kind: 'waiting', problem: null }, isOpen: false, shown: {}, usage: { period: 'month', by: 'account', units: 'cost' }, table: null, isConfirming: false, resetting: null, keyAnswer: null },
  session: { filters: [], taken: null },
  global: { reading: null },
}
