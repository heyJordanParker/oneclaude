export type OneclaudeFilter = {
  name: string
  responses?: boolean
  timeoutSeconds?: number
  failOpen?: boolean
} & (
  | { url: string; observabilityMode?: boolean; interface?: never; metadata?: never }
  | { interface: string; metadata?: Readonly<Record<string, unknown>>; url?: never; observabilityMode?: never }
)

export type Oneclaude = {
  addFilter(input: OneclaudeFilter): Promise<void>
  removeFilter(input: { name: string }): Promise<void>
}

// FiltersView is what became of a session's filters: saved are the ones
// oneclaude keeps for the session and brings to the pool by itself, and taken
// the ones in the last record of the session the pool answered with 200.
export type FiltersView = { readonly saved: readonly OneclaudeFilter[]; readonly taken: readonly OneclaudeFilter[] }

export type Family = 'opus' | 'sonnet' | 'haiku' | 'fable'

export type Pool = {
  readonly used: number
  readonly even: number
  readonly pace?: number
  readonly next_refill?: string
  readonly refill_gain: number
  readonly agents: number
  readonly accounts: number
  readonly known: number
  readonly limit_reached: boolean
}

export type Account = {
  readonly name: string
  readonly auth_index?: string
  readonly plan?: string
  readonly known: boolean
  readonly used: number
  readonly resets_at?: string
  readonly observed_at?: string
  readonly projected: boolean
  readonly empty: boolean
  readonly signed_out: boolean
  readonly signs_out_at?: string
  readonly refused?: string
  readonly throttled_at?: string
  readonly reset?: Reset
  readonly agents: Readonly<Partial<Record<Family, number>>>
  readonly limits: Readonly<Partial<Record<Family, number>>>
}

// A Reset is a limit reset Anthropic offers an account that refills its week:
// its label, how many are left, and when they expire.
export type Reset = { readonly label: string; readonly left: number; readonly expires: string }

// A LogEntry is one event that changed where requests go, worded by the
// plugin.
export type LogEntry = {
  readonly at: string
  readonly level: 'WARN' | 'INFO'
  readonly text: string
}

// A Codex account the proxy holds. oneclaude routes none of its requests. It
// shows its weekly usage, and usage() and history() count its requests, which
// history() finds by its auth_index.
export type Codex = {
  readonly auth_index?: string
  readonly name: string
  readonly known: boolean
  readonly used: number
  readonly resets_at?: string
  readonly projected: boolean
  readonly empty: boolean
}

// change counts the changes to the status, and blocks_change the events that
// may have changed the proxy's blocks. answers_within_ms is when the answer
// to status.json?after=<change> comes at the latest. reads_blocks marks the
// one answer per machine whose program reads the blocks of its blocks change.
// The plugin of oneclaude 0.9.3 and earlier sends none of them, and answers
// at once.
export type Status = {
  readonly version: string
  readonly now: string
  readonly change?: number
  readonly blocks_change?: number
  readonly answers_within_ms?: number
  readonly reads_blocks?: boolean
  readonly pool: Pool
  readonly accounts: readonly Account[]
  readonly codex: readonly Codex[]
  readonly log: readonly LogEntry[]
}

// A Block is a cooldown the proxy holds on an account, for one model or for
// all of them, until it ends. Blocks maps each account's auth_index to its
// blocks.
export type Block = { readonly model?: string; readonly until: string; readonly reason: string }

export type Blocks = Readonly<Record<string, readonly Block[]>>

export type Problem = 'proxy-down' | 'plugin-off' | 'unreadable'

export type Reading = { readonly status: Status; readonly blocks: Blocks }

export type Period = 'quarter' | 'month' | 'week' | 'yesterday' | 'today'
export type Breakdown = 'account' | 'model' | 'agent' | 'project' | 'worktree' | 'session' | 'time' | 'minute'
export type Units = 'cost' | 'tokens'

// Tokens and Cost are counted by kind. A cost is in dollars at API list
// prices, a cache write at the rate of the cache Claude Code writes it to.
export type Tokens = { readonly input: number; readonly output: number; readonly cache_write: number; readonly cache_read: number }
export type Cost = Tokens

// A UsageRow is one row of the Usage table as the plugin labels it. Its key
// is '' for requests whose account, agent type, project, worktree or session was not
// recorded.
export type UsageRow = { readonly key: string; readonly label: string; readonly tokens: Tokens; readonly cost: Cost }

// UsageTable is the plugin's Usage table for one period and breakdown, rows
// largest first or newest first by time, and the last 30 days for the chart.
export type UsageTable = {
  readonly today: string
  readonly rows: readonly UsageRow[]
  readonly total: UsageRow
  readonly days: readonly { readonly day: string; readonly rows: readonly UsageRow[] }[]
}

// An Outcome is how a request ended: throttled is Anthropic's 429, overloaded
// its 529, quota a refusal at the weekly limit, cancelled a request the person
// stopped, and error any other failure.
export type Outcome = 'ok' | 'cancelled' | 'throttled' | 'overloaded' | 'quota' | 'error'

// An HourHistory is one account's requests in the hour that starts at at.
// outcomes adds up to requests, and holds no outcome that never happened.
export type HourHistory = {
  readonly at: string
  readonly requests: number
  readonly outcomes: Readonly<Partial<Record<Outcome, number>>>
  readonly tokens: Tokens
}

// History is each account's requests by the hour and the log, for the last 7
// days, both oldest first. An hour with no request is left out. An account the
// proxy no longer holds has no auth_index, and a hash as its name.
export type History = {
  readonly now: string
  readonly accounts: readonly { readonly name: string; readonly auth_index?: string; readonly hours: readonly HourHistory[] }[]
  readonly log: readonly LogEntry[]
}

// PoolView is what the pool line and the Accounts view draw from: the
// pool's latest reading, and why the latest ask brought none.
export type PoolView = { readonly reading: Reading | null; readonly problem: Problem | null }

export type PanelPage = 'dashboard' | 'sign-in'

declare module 'claude-code' {
  interface CmodDependencies {
    oneclaude: Oneclaude
  }
  interface CmodInterfaces {
    'oneclaude/Pool': {
      methods: {
        status(): PoolView
        usage(query: { readonly period: Period; readonly by: Breakdown; readonly units: Units; readonly project?: string }): UsageTable | null
        history(): History | null
        retry(input: { readonly account: string }): void
        reset(input: { readonly account: string }): void
        panelLink(input: { readonly page: PanelPage }): { readonly href: string }
        openPanel(input: { readonly page: PanelPage }): void
        optimizePrompt(): { readonly text: string }
      }
      events: { Change: { readonly change?: number } }
    }
    'oneclaude/Filters': {
      methods: { state(): FiltersView }
      events: { Change: Record<string, never> }
    }
  }
}
