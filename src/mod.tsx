import { defineMod, http, mods, provide, sessions, settings, tools, type Mod, type Step } from '../node_modules/@cmodjs/core/mod.js'
import { program } from '../node_modules/@cmodjs/core/jobs/program.js'
import { slashCommand } from '../node_modules/@cmodjs/core/jobs/slash-command.js'
import { Box, Input, Text } from '../node_modules/@cmodjs/core/ui/elements.js'
import type { OneclaudeFilter } from '../types/index.js'
import { baseUrlOf, keyOf, LOCAL_POOL, poolOf, saveKey } from './proxy.js'
import { recordOf } from './record.js'
import { retryOf } from './retry.js'
import { initialState, type OneclaudeState } from './state.js'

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

// useProxy points Claude Code at the local pool once oneclaude's plugin
// answers there, only while it points nowhere, so cmod records the value and
// takes only it back when oneclaude is removed.
async function useProxy(): Promise<boolean> {
  if ((await baseUrlOf()) !== undefined) return true
  const response = await http.fetch(`${LOCAL_POOL}/v0/resource/plugins/oneclaude/status.json`).catch(() => undefined)
  if (response?.ok !== true) return false
  await settings.user.update({ env: { ANTHROPIC_BASE_URL: LOCAL_POOL } })
  return true
}

export const oneclaude = defineMod({
  name: 'oneclaude',
  state: initialState,
  installer: [askKey],

  async setup(mod) {
    // oneclaude's program provides oneclaude/Pool to every app on the
    // computer: cmod-claude-code, Herdr and the browser.
    mod.use(program({ command: ['oneclaude', 'serve'], singleInstance: true }))
    const filters = provide('oneclaude/Filters', { state: () => record.state() })
    const record = recordOf(mod, () => filters.tell('Change', {}))
    // cmod-claude-code opens its Accounts view when this command runs, so a
    // session without it has no such command. setup never waits for the
    // answer, because cmod runs no addFilter before setup returns.
    void mods.isLoaded('cmod-claude-code').catch((error: unknown) => {
      mod.log(`oneclaude adds /accounts, though it could not tell whether cmod-claude-code runs: ${String(error)}`)
      return true
    }).then((isLoaded) => {
      if (isLoaded) mod.use(slashCommand({
        name: 'accounts',
        description: 'Show every Claude account: combined usage, pace, agents and the log',
        reply: () => undefined,
      }))
    })
    sessions.current.onSubagentStart((task) => {
      if (task.owner.agentType !== undefined) void record.addAgent(task.id, task.owner.agentType)
    })
    sessions.current.onSessionStart({ source: /^(clear|resume|fork)$/ }, () => void record.begin())
    sessions.current.onCwdChange(() => void record.send())
    // The record goes to the proxy the settings name, and holds only the
    // filters whose mod runs, so a change of either sends it again.
    settings.onChange({ source: 'user' }, () => void record.send())
    tools.onChange(() => void record.send())
    void record.begin()
    const point = async (): Promise<void> => pointed(await useProxy().catch((error: unknown) => {
      mod.log(`oneclaude could not point Claude Code at the proxy: ${String(error)}`)
      return false
    }))
    const pointed = retryOf(mod, () => void point())
    void point()
    return {
      addFilter: (input: OneclaudeFilter) => record.addFilter(input),
      removeFilter: (input: { name: string }) => record.removeFilter(input),
    }
  },
})
