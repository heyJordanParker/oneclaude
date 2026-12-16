import { BelowPrompt, Dashboard, defineMod, device, http, mods, provide, sessions, settings, type Mod, type Step, type Timer } from '../node_modules/@cmodjs/core/mod.js'
import { slashCommand } from '../node_modules/@cmodjs/core/jobs/slash-command.js'
import { Box, Input, Text } from '../node_modules/@cmodjs/core/ui/elements.js'
import type { Account, Blocks, OneclaudeFilter, PoolView, Problem, Reading, Status } from '../types/index.js'
import { lineOf, PoolLine } from './components/pool-line.js'
import { accountsView, showUsage } from './views/accounts.js'
import { recordOf } from './record.js'
import { initialState, type OneclaudeState } from './state.js'
import { barsOf, baseUrlOf, DASHBOARD, FRAME_MS, glide, keyOf, LINE, LOCAL_POOL, openPanel, poolOf, read, reset, retry, saveKey, sharedBlocks, SIGN_IN, type Shown } from './status.js'
import { optimizePrompt, readUsage } from './usage.js'

// RETRY_MS are the waits before the mod asks a pool that failed it again,
// doubling from 1 to 16 seconds, as cmod restarts a program, then 16 seconds
// on. A plugin that holds no ask for its next change answers at once, so the
// mod asks it again after the first.
export const RETRY_MS = [1000, 2000, 4000, 8000, 16_000]

// checkKey asks the pool once whether it takes the key the person entered,
// and keeps it once it does.
async function checkKey(mod: Mod<OneclaudeState>, key: string): Promise<void> {
  mod.state.memory.pool = await poolOf()
  const response = await http.fetch(`${mod.state.memory.pool}/v0/management/plugins/oneclaude/status`, { headers: { Authorization: `Bearer ${key}` } }).catch(() => undefined)
  if (response?.ok === true) await saveKey(mod, key)
  mod.state.memory.keyAnswer = response?.ok === true ? 'saved' : response?.status === 401 ? 'wrong' : 'unanswered'
}

// askKey asks for the proxy's management key when oneclaude holds none the
// proxy took: CLIProxyAPI was installed with a key of its own, or the key
// changed since.
export const askKey: Step<OneclaudeState> = {
  id: 'management-key',
  title: "CLIProxyAPI's management key",
  render: (mod) => (
    <Box flexDirection="column">
      <Text>oneclaude reads and clears the proxy's blocks, and tells it each session's project, agents and filters, with the management key you set for CLIProxyAPI.</Text>
      <Input key="management-key" label="› " submitLabel="save" onSubmit={(key) => void checkKey(mod, key)} />
      {mod.state.memory.keyAnswer === 'saved' ? <Text color="success">✔ saved</Text>
        : mod.state.memory.keyAnswer === 'wrong' ? <Text color="error">The proxy at {mod.state.memory.pool} refused that key.</Text>
        : mod.state.memory.keyAnswer === 'unanswered' ? <Text color="error">The proxy at {mod.state.memory.pool} didn't answer.</Text>
        : <Text>{''}</Text>}
    </Box>
  ),
  isDone: async (mod) => (await keyOf(mod)) !== undefined,
}

const MINUTE_MS = 60_000

export const oneclaude = defineMod({
  name: 'oneclaude',
  state: initialState,
  installer: [askKey],

  async setup(mod) {
    mod.state.memory.reading ??= mod.state.global.reading
    mod.state.memory.line = lineOf(mod.state.memory.reading, null, undefined)
    // While cmod-claude-code runs, it draws the pool line and the Accounts
    // view from oneclaude/Pool, so the person swaps between the two by
    // turning it on or off.
    const isDrawnByCmodClaudeCode = await mods.isLoaded('cmod-claude-code').catch((error: unknown) => {
      mod.log(`oneclaude draws the pool itself, because it could not tell whether cmod-claude-code runs: ${String(error)}`)
      return false
    })
    const view = isDrawnByCmodClaudeCode ? undefined : mod.views.add(accountsView)
    const accountNamed = (name: string): Account => {
      const account = mod.state.memory.reading?.status.accounts.find((each) => each.name === name)
      if (account === undefined) throw new Error(`The pool holds no account ${name}.`)
      return account
    }
    const failWith = (cause: string | undefined): void => {
      if (cause !== undefined) throw new Error(cause)
    }
    const provided = provide('oneclaude/Pool', {
      status: () => JSON.parse(JSON.stringify({ reading: mod.state.memory.reading, problem: mod.state.memory.problem })) as PoolView,
      usage: ({ period, by, units }) => readUsage(mod.state.memory.pool, period, by, units),
      retry: async ({ account }) => failWith(await retry(mod, accountNamed(account))),
      reset: async ({ account }) => failWith(await reset(mod, accountNamed(account))),
      openPanel: ({ page }) => openPanel(mod, page === 'dashboard' ? DASHBOARD : SIGN_IN),
      optimizePrompt: async () => ({ text: await optimizePrompt(mod.state.memory.pool) }),
    })
    const tellChange = (): void => {
      const change = mod.state.memory.reading?.status.change
      provided.tell('Change', change === undefined ? {} : { change })
    }
    // showLine works out what the pool line draws, and assigns it only when it
    // changed, so a status that moves nothing the line shows redraws nothing.
    let received = Date.now()
    const nowOf = (reading: Reading | null): string | undefined => reading === null ? undefined : new Date(Date.parse(reading.status.now) + Date.now() - received).toISOString()
    const showLine = (): void => {
      const { reading, problem, shown } = mod.state.memory
      const line = lineOf(reading, problem, shown[LINE], nowOf(reading))
      if (JSON.stringify(line) !== JSON.stringify(mod.state.memory.line)) mod.state.memory.line = line
    }
    const keep = (reading: Reading): void => {
      if (mod.state.memory.reading?.status !== reading.status) received = Date.now()
      mod.state.memory.reading = reading
      tellChange()
      const saved = mod.state.global.reading
      if (saved === null || saved.status.change !== reading.status.change || saved.status.change === undefined || JSON.stringify(saved.blocks) !== JSON.stringify(reading.blocks)) mod.state.global.reading = reading
    }
    let frames: Timer | undefined
    const settle = (): void => {
      frames?.stop()
      frames = undefined
    }
    const frame = (): void => {
      const reading = mod.state.memory.reading
      if (reading === null) return settle()
      const shown: Record<string, Shown> = {}
      let isMoving = false
      for (const [key, target] of Object.entries(barsOf(reading.status))) {
        const next = glide(mod.state.memory.shown[key] ?? target, target)
        shown[key] = next
        isMoving ||= next.used !== target.used || next.pace !== target.pace
      }
      if (JSON.stringify(shown) !== JSON.stringify(mod.state.memory.shown)) mod.state.memory.shown = shown
      showLine()
      if (!isMoving) settle()
    }
    const animate = (): void => {
      frames ??= mod.every(FRAME_MS, frame)
    }
    // useProxy points Claude Code at the local pool once it answers with
    // oneclaude's status, once a session and only while it points nowhere, so
    // cmod records the value and takes only it back when oneclaude is removed.
    let isUsingProxy = false
    const useProxy = async (): Promise<void> => {
      if (isUsingProxy) return
      isUsingProxy = true
      if ((await baseUrlOf()) === undefined) await settings.user.update({ env: { ANTHROPIC_BASE_URL: LOCAL_POOL } })
    }
    const showProblem = (problem: Problem | null): void => {
      if (mod.state.memory.problem === problem) return
      mod.state.memory.problem = problem
      tellChange()
      showLine()
    }
    const record = recordOf(mod)
    // showBlocks draws the proxy's blocks as of the newest status's blocks
    // change, one reading at a time: the reading another session of this
    // machine took, or its own when the pool named this session the reader
    // of that change. A plugin with no blocks change has the blocks read
    // once. A change with no reading yet is drawn at a later status.
    let blocksShown: { readonly change: number | undefined; readonly blocks: Blocks } | undefined
    let blocksWanted: { readonly change: number | undefined; readonly isReader: boolean } = { change: undefined, isReader: false }
    let isReadingBlocks = false
    const showBlocks = async (status: Status): Promise<void> => {
      const isReader = status.reads_blocks === true || status.blocks_change === undefined
      blocksWanted = { change: status.blocks_change, isReader: isReader || (blocksWanted.change === status.blocks_change && blocksWanted.isReader) }
      if (isReadingBlocks) return
      isReadingBlocks = true
      try {
        while (blocksShown === undefined || blocksShown.change !== blocksWanted.change) {
          const wanted = blocksWanted
          const blocks = await sharedBlocks(mod, wanted.change, wanted.isReader)
          if (blocks === undefined) return
          const reading = mod.state.memory.reading
          if (reading !== null) keep({ ...reading, blocks })
          showLine()
          blocksShown = { change: wanted.change, blocks }
        }
      } finally {
        isReadingBlocks = false
      }
    }
    let usageReading: Promise<void> | undefined
    // draw shows a status the pool answered with the blocks this session
    // drew, which /clear keeps, then the blocks of its blocks change, and the
    // Usage table while the Accounts view is open, and sends the record the
    // pool lacks.
    const draw = (status: Status): void => {
      showProblem(null)
      keep({ status, blocks: blocksShown?.blocks ?? mod.state.memory.reading?.blocks ?? {} })
      showLine()
      animate()
      void showBlocks(status)
      void record.send()
      void useProxy()
      if (view === undefined) return
      if (mod.state.memory.isOpen !== view.isOpen) mod.state.memory.isOpen = view.isOpen
      if (view.isOpen) usageReading ??= showUsage(mod).finally(() => {
        usageReading = undefined
      })
    }
    const machine = device.read().then(({ id }) => id, (error: unknown) => {
      mod.log(`oneclaude names no machine to the pool, so this session reads every blocks change itself: ${String(error)}`)
      return undefined
    })
    // ask asks the pool Claude Code uses for its status after the change
    // after, naming this machine. A pool that brings none shows the problem,
    // and so does one that sends nothing by the time the last status named,
    // while the ask waits on.
    const ask = async (after: number | undefined): Promise<Status | undefined> => {
      const [pool, machineId] = await Promise.all([poolOf(), machine])
      mod.state.memory.pool = pool
      const within = mod.state.memory.reading?.status.answers_within_ms
      const silence = within === undefined ? undefined : mod.after(within, () => {
        mod.log(`${pool} sent no status within ${within} ms`)
        showProblem('proxy-down')
      })
      const answer = await read(pool, after, machineId).finally(() => silence?.stop())
      if (!('problem' in answer)) return answer.status
      mod.log(`${pool} brought no status: ${answer.cause}`)
      showProblem(answer.problem)
      return undefined
    }
    const pause = (ms: number): Promise<void> => new Promise((resolve) => void mod.after(ms, resolve))
    // follow asks for the status after the change it last drew, so the pool
    // answers at its next change, and asks again at each answer. A failed
    // ask keeps the last status on screen, and the next ask waits the next of
    // RETRY_MS and asks for the status at once.
    const follow = async (): Promise<void> => {
      let after: number | undefined
      let failures = 0
      for (;;) {
        const status = await ask(after).catch((error: unknown) => {
          mod.log(`oneclaude could not ask the pool for its status: ${String(error)}`)
          return undefined
        })
        if (status === undefined) {
          after = undefined
          await pause(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]!)
          continue
        }
        failures = 0
        if (after !== undefined && status.change === after) {
          showProblem(null)
          continue
        }
        after = status.change
        draw(status)
        if (after === undefined) await pause(RETRY_MS[0]!)
      }
    }
    // toggle opens or closes the view. The toggle line follows the view, and
    // each status what the Sidebar shows, as after its ×.
    const toggle = async (): Promise<void> => {
      if (view === undefined) return
      if (!view.isOpen) {
        mod.state.memory.isConfirming = false
        void showUsage(mod)
        mod.state.memory.shown = Object.fromEntries(Object.entries(mod.state.memory.shown).map(([key, shown]) => [key, key === LINE ? shown : { used: 0, pace: 0 }]))
        animate()
      }
      await view.toggle({ focus: true })
      if (mod.state.memory.isOpen !== view.isOpen) mod.state.memory.isOpen = view.isOpen
    }
    if (view !== undefined) {
      const showTrouble = async (key: string): Promise<void> => {
        if (!view.isOpen) await toggle()
        await view.scrollTo({ key }, { block: 'start' })
      }
      mod.widgets.add({
        id: 'pool',
        title: 'Pool usage',
        areas: [BelowPrompt, Dashboard],
        render: (current) => <PoolLine line={current.state.memory.line} isOpen={current.state.memory.isOpen} onToggle={toggle} onTrouble={showTrouble} />,
      })
    }
    mod.use(slashCommand({
      name: 'accounts',
      description: 'Show every Claude account: combined usage, pace, agents and the log',
      reply: toggle,
    }))
    sessions.current.onSubagentStart((task) => {
      if (task.owner.agentType !== undefined) void record.addAgent(task.id, task.owner.agentType)
    })
    // start begins each session the mod runs in: this one, and each one
    // /clear, /resume or a fork starts, which empty the memory.
    const start = (): void => {
      mod.state.memory.reading ??= mod.state.global.reading
      showLine()
      void poolOf().then((pool) => {
        mod.state.memory.pool = pool
        return record.send()
      })
    }
    sessions.current.onSessionStart({ source: /^(clear|resume|fork)$/ }, start)
    sessions.current.onCwdChange(() => void record.send())
    start()
    mod.every(MINUTE_MS, showLine)
    void follow()
    return {
      addFilter: (input: OneclaudeFilter) => record.addFilter(input),
      removeFilter: (input: { name: string }) => record.removeFilter(input),
    }
  },
})
