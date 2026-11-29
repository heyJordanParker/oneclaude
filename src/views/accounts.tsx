import { Prompt, sessions, type Mod, type ViewInit } from '../../node_modules/@cmodjs/core/mod.js'
import { Tabs } from '../../node_modules/@cmodjs/core/ui/components.js'
import { Box, Button, Text } from '../../node_modules/@cmodjs/core/ui/elements.js'
import { poolBar } from '../components/pool-bar.js'
import { Facts, factText, type Fact } from '../components/pool-line.js'
import { calendarOf, WeeklyResets } from '../components/weekly-resets.js'
import type { OneclaudeState, UsageView } from '../state.js'
import { ACCOUNTS, ago, agentsOf, BAR_WIDTH, blocksOf, claudeKey, clockOf, codexKey, DASHBOARD, evenOf, FAMILIES, momentOf, openPanel, paceOf, percent, plural, POOL, PROBLEMS, reset, retry, rowKey, SIGN_IN, until, warningOf, type Account, type Blocks, type Codex, type LogEntry, type Shown, type Status } from '../status.js'
import { BREAKDOWNS, dailyChart, GUTTER, optimizePrompt, PERIODS, readUsage, UNITS, usageLayout, type TableLine, type UsageTable } from '../usage.js'

const COMBINED = 'Combined usage'
const GAP = 2
const INSET = 3
const CONTROL = 7

// showUsage reads the Usage table for the view, after a change to it, and
// keeps the answer only while the view is still the one asked for. A table
// that does not come keeps the last one on screen.
export async function showUsage(mod: Mod<OneclaudeState>, change: Partial<UsageView> = {}): Promise<void> {
  const view = { ...mod.state.memory.usage, ...change }
  mod.state.memory.usage = view
  const table = await readUsage(mod.state.memory.pool, view.period, view.by, view.units)
  const { period, by, units } = mod.state.memory.usage
  if (table !== null && period === view.period && by === view.by && units === view.units) mod.state.memory.table = table
}

// A Row is one bar: its name, the bar, then its facts, the first of which is
// how full it is, then what needs the person on it. A Sidebar too narrow for
// every row on one line puts each row's facts but the first on a second line,
// under the bar.
type Row = { readonly key?: string; readonly name: string; readonly shown?: Shown; readonly facts: readonly Fact[]; readonly color?: string; readonly trouble?: JSX.Element; readonly reset?: JSX.Element }

const LOG_SHOWN = 10

export const accountsView: ViewInit<OneclaudeState> = {
  id: 'accounts',
  title: 'Accounts',
  render: (mod, { columns }) => {
    const { reading, problem } = mod.state.memory
    if (reading === null) return problem === null ? <Text dimColor>Reading your accounts</Text> : <Text color="warning">{`oneclaude: ${PROBLEMS[problem]}`}</Text>
    const { status, blocks } = reading
    const shown = mod.state.memory.shown
    const combined = combinedRow(status, shown[POOL])
    const claude = status.accounts.map((account) => claudeRow(mod, account, blocks, status.now, shown[claudeKey(account)]))
    const codex = status.codex.map((account) => codexRow(account, status.now, shown[codexKey(account)]))
    const rows = [combined, ...claude, ...codex]
    const width = Math.max(...rows.map((row) => row.name.length))
    const isNarrow = rows.some((row) => INSET * 2 + width + GAP + BAR_WIDTH + GAP + factText(row.facts).length > columns)
    const draw = (row: Row): JSX.Element => <RowView row={row} width={width} isNarrow={isNarrow} />
    return (
      <Box flexDirection="column" gap={1} paddingX={1}>
        {problem === null ? null : <Box paddingX={2}><Text color="warning">{warningOf(problem, status)}</Text></Box>}
        <Box borderStyle="round" borderDimColor paddingX={1} flexDirection="column">
          {draw(combined)}
        </Box>
        <Section key={ACCOUNTS} title="Claude accounts">{claude.map(draw)}</Section>
        {codex.length > 0 ? <Section title="Codex accounts">{codex.map(draw)}</Section> : null}
        <ResetsSection accounts={status.accounts} now={status.now} width={width} columns={columns - INSET * 2} />
        <UsageSection mod={mod} table={mod.state.memory.table} view={mod.state.memory.usage} columns={columns - INSET * 2} />
        {mod.state.memory.table === null ? null : <ChartSection table={mod.state.memory.table} view={mod.state.memory.usage} />}
        {status.log.length === 0 ? null : <LogSection log={status.log} />}
        <Box paddingX={2} gap={2}>
          <Button key="open-dashboard" dimColor onPress={() => void openPanel(mod, DASHBOARD)} label="Open dashboard" />
          <Button key="add-account" dimColor onPress={() => void openPanel(mod, SIGN_IN)} label="Add account" />
        </Box>
      </Box>
    )
  },
}

// A Section is a bold title, an empty line, then its rows, one empty line
// apart, because full-height bars on adjoining lines touch.
function Section({ key, title, children }: { readonly key?: string; readonly title: string; readonly children: readonly JSX.Element[] }): JSX.Element {
  return (
    <Box key={key} flexDirection="column" gap={1} paddingX={2}>
      <Text bold>{title}</Text>
      <Box flexDirection="column" gap={1}>{children}</Box>
    </Box>
  )
}

function ResetsSection({ accounts, now, width, columns }: { readonly accounts: readonly Account[]; readonly now: string; readonly width: number; readonly columns: number }): JSX.Element | null {
  const calendar = calendarOf(accounts, now, columns - width - GAP)
  if (calendar.lanes.length === 0) return null
  return <Section title="Weekly resets">{[<WeeklyResets calendar={calendar} width={width} />]}</Section>
}

// RowView draws a row's name in a column as wide as the longest name, and
// beside it the bar and its facts, then its trouble on a line of its own, or
// for a row with no bar its facts and its trouble on one line, and last its
// banked reset.
function RowView({ row, width, isNarrow }: { readonly row: Row; readonly width: number; readonly isNarrow: boolean }): JSX.Element {
  return (
    <Box key={row.key} gap={GAP}>
      <Box flexShrink={0} minWidth={width}><Text>{row.name}</Text></Box>
      <Box flexDirection="column" flexGrow={1} minWidth={0}>{rowBody(row, isNarrow)}</Box>
    </Box>
  )
}

function rowBody(row: Row, isNarrow: boolean): JSX.Element[] {
  return [...rowLines(row, isNarrow), ...(row.reset === undefined ? [] : [row.reset])]
}

function rowLines(row: Row, isNarrow: boolean): JSX.Element[] {
  if (row.shown === undefined) {
    return [
      <Box gap={GAP}>
        {row.facts.length === 0 ? null : <Facts facts={row.facts} color={row.color} />}
        {row.trouble ?? null}
      </Box>,
    ]
  }
  const bar = <Box flexShrink={0}>{poolBar(row.shown)}</Box>
  const [first, ...rest] = row.facts
  const lines = isNarrow
    ? [<Box gap={GAP}>{bar}<Facts facts={first === undefined ? [] : [first]} color={row.color} /></Box>, <Facts facts={rest} color={row.color} />]
    : [<Box gap={GAP}>{bar}<Facts facts={row.facts} color={row.color} /></Box>]
  return row.trouble === undefined ? lines : [...lines, row.trouble]
}

function combinedRow(status: Status, shown: Shown | undefined): Row {
  const { pool, now } = status
  const unread = pool.accounts - pool.known
  return {
    name: COMBINED,
    shown: shown ?? { used: pool.used, pace: pool.even },
    facts: [
      percent(pool.used),
      ...(pool.pace === undefined ? [] : [{ ahead: pool.pace }]),
      ...(pool.next_refill === undefined ? [] : [`next refill in ${until(pool.next_refill, now)} frees ${percent(pool.refill_gain)}`]),
      plural(pool.agents, 'agent'),
      ...(unread > 0 ? [`${plural(unread, 'account')} not read yet`] : []),
    ],
  }
}

// claudeRow is one Claude account. An account in trouble shows what is wrong
// in a word or two and the one button that fixes it: Sign in when Anthropic
// rejects its login or the proxy can't renew it, else Retry. The log holds
// the reason. A nearly empty account Anthropic offers a reset shows Reset.
function claudeRow(mod: Mod<OneclaudeState>, account: Account, blocks: Blocks, now: string, shown: Shown | undefined): Row {
  const key = rowKey(account)
  const signIn = <Button key={`sign-in-${account.name}`} dimColor onPress={() => void openPanel(mod, SIGN_IN)} label="Sign in" />
  if (account.refused !== undefined) {
    return { key, name: account.name, facts: [], trouble: <TroubleView text="refused"><RetryButton mod={mod} account={account} /></TroubleView> }
  }
  if (account.signed_out) {
    return { key, name: account.name, facts: [], trouble: <TroubleView text="signed out">{signIn}</TroubleView> }
  }
  const last = blocksOf(account, blocks, now).map((block) => block.until).sort().at(-1)
  const trouble = account.signs_out_at !== undefined ? <TroubleView text={`signs out at ${momentOf(account.signs_out_at, now)}`}>{signIn}</TroubleView>
    : last !== undefined ? <TroubleView text={`blocked until ${momentOf(last, now)}`}><RetryButton mod={mod} account={account} /></TroubleView>
    : undefined
  const reset = account.reset === undefined ? undefined : <ResetView mod={mod} account={account} now={now} />
  if (!account.known) return { key, name: account.name, facts: ['not read yet'], trouble, reset }
  const agents = FAMILIES.filter((family) => (account.agents[family] ?? 0) > 0).map((family) => `${account.agents[family]} ${family}`)
  return {
    key,
    name: account.name,
    shown: shown ?? { used: account.used, pace: paceOf(account, now) },
    color: account.empty ? 'error' : undefined,
    facts: [
      ...usageFacts(account, now),
      ...(account.throttled_at === undefined ? [] : [`throttled ${ago(account.throttled_at, now)}`]),
      agentsOf(account) === 0 ? 'idle' : agents.join(', '),
      ...(account.projected ? ['refilled since its last reading'] : []),
    ],
    trouble,
    reset,
  }
}

function TroubleView({ text, children }: { readonly text: string; readonly children: JSX.Element }): JSX.Element {
  return (
    <Box gap={2}>
      <Text color="warning">{text}</Text>
      {children}
    </Box>
  )
}

function RetryButton({ mod, account }: { readonly mod: Mod<OneclaudeState>; readonly account: Account }): JSX.Element {
  const press = async (): Promise<void> => {
    const failure = await retry(mod, account)
    if (failure !== undefined) mod.toast.error(`Could not clear ${account.name}'s blocks`, { description: failure })
  }
  return <Button key={`retry-${account.name}`} dimColor onPress={press} label="Retry" />
}

// ResetView shows the resets Anthropic banks for an account, and asks first,
// in its own place, because a reset refills a whole week and Anthropic gives
// few.
function ResetView({ mod, account, now }: { readonly mod: Mod<OneclaudeState>; readonly account: Account; readonly now: string }): JSX.Element {
  const offer = account.reset!
  const keep = (): void => {
    mod.state.memory.resetting = null
  }
  if (mod.state.memory.resetting !== account.name) {
    return (
      <Box gap={2}>
        <Text dimColor>{`${plural(offer.left, 'reset')} until ${momentOf(offer.expires, now)}`}</Text>
        <Button key={`reset-${account.name}`} dimColor onPress={() => { mod.state.memory.resetting = account.name }} label="Reset" />
      </Box>
    )
  }
  const press = async (): Promise<void> => {
    keep()
    const failure = await reset(mod, account)
    if (failure !== undefined) mod.toast.error(`Could not reset ${account.name}'s week`, { description: failure })
  }
  return (
    <Box flexDirection="column">
      <Text bold wrap="wrap">{`Use ${offer.label} on ${account.name}?`}</Text>
      <Text dimColor wrap="wrap">{`It refills ${account.name}'s week now. ${plural(offer.left, 'reset')} left.`}</Text>
      <Box gap={2}>
        <Button key={`reset-confirm-${account.name}`} variant="primary" onPress={press} label="Reset" />
        <Button key={`reset-keep-${account.name}`} dimColor onPress={keep} label="Keep it" />
      </Box>
    </Box>
  )
}

function codexRow(account: Codex, now: string, shown: Shown | undefined): Row {
  if (!account.known) return { name: account.name, facts: ['not read yet'] }
  return {
    name: account.name,
    shown: shown ?? { used: account.used, pace: paceOf(account, now) },
    color: account.empty ? 'error' : undefined,
    facts: [
      ...usageFacts(account, now),
      ...(account.projected ? ['refilled since its last reading'] : []),
    ],
  }
}

function usageFacts(account: Account | Codex, now: string): Fact[] {
  const even = evenOf(account, now)
  return [
    account.empty ? 'empty' : percent(account.used),
    ...(account.empty || even === undefined ? [] : [{ ahead: account.used - even }]),
    `refills in ${until(account.resets_at, now)}`,
  ]
}

// Choices is one row of the Usage controls: its name, then a tab per choice,
// the chosen one selected.
function Choices<Choice extends string>({ name, choices, chosen, onChoose }: { readonly name: string; readonly choices: readonly (readonly [Choice, string])[]; readonly chosen: Choice; readonly onChoose: (choice: Choice) => void }): JSX.Element {
  return (
    <Box gap={1}>
      <Box flexShrink={0} minWidth={CONTROL}><Text dimColor>{name}</Text></Box>
      <Tabs tabs={choices.map(([key, label]) => ({ key, label }))} selected={chosen} onSelect={(key) => onChoose(key as Choice)} />
    </Box>
  )
}

// TableRow draws one line of the Usage table. Total, the last column, is in
// Claude's color, and a cache share under 90% in the warning color, so the
// eye lands on what each row costs and on where it starts cold.
function TableRow({ line, isHeader = false, isTotal = false }: { readonly line: TableLine; readonly isHeader?: boolean; readonly isTotal?: boolean }): JSX.Element {
  const last = line.cells.length - 1
  const cached = last - 2
  const cells = line.cells.map((cell, index) => {
    const text = index === 0 ? cell : `${GUTTER}${cell}`
    if (isHeader) return text
    if (index === last) return <Text color="claude">{text}</Text>
    if (index === cached && line.cold) return <Text color="warning">{text}</Text>
    return text
  })
  return <Text dimColor={isHeader} bold={isTotal}>{cells}</Text>
}

function UsageSection({ mod, table, view, columns }: { readonly mod: Mod<OneclaudeState>; readonly table: UsageTable | null; readonly view: UsageView; readonly columns: number }): JSX.Element {
  if (table === null) return <Section title="Usage">{[<Text dimColor>Reading the request log</Text>]}</Section>
  const wide = usageLayout(table, view.units, true)
  const layout = wide.width <= columns ? wide : usageLayout(table, view.units, false)
  const isUnrecorded = (view.by === 'agent' || view.by === 'project') && table.rows.some((row) => row.key === '')
  return (
    <Section key="usage" title="Usage">
      {[
        <Box flexDirection="column">
          <Choices name="Period" choices={PERIODS} chosen={view.period} onChoose={(period) => void showUsage(mod, { period })} />
          <Choices name="By" choices={BREAKDOWNS} chosen={view.by} onChoose={(by) => void showUsage(mod, { by })} />
          <Choices name="Show" choices={UNITS} chosen={view.units} onChoose={(units) => void showUsage(mod, { units })} />
        </Box>,
        <Box flexDirection="column">
          <TableRow line={layout.header} isHeader />
          {layout.rows.map((line) => <TableRow line={line} />)}
          <TableRow line={layout.total} isTotal />
        </Box>,
        ...(isUnrecorded ? [<Text dimColor wrap="wrap">Not recorded: requests from before oneclaude recorded agent types and projects, and from conversations whose record never reached the pool.</Text>] : []),
        <Optimize mod={mod} />,
      ]}
    </Section>
  )
}

// Optimize asks the person's agent to optimize their usage. It asks first,
// in its own place, because the prompt becomes a turn in the conversation
// they are in.
function Optimize({ mod }: { readonly mod: Mod<OneclaudeState> }): JSX.Element {
  if (!mod.state.memory.isConfirming) {
    return <Box><Button key="optimize" dimColor onPress={() => { mod.state.memory.isConfirming = true }} label="Optimize usage" /></Box>
  }
  const send = async (): Promise<void> => {
    const [agents, projects, models] = await Promise.all((['agent', 'project', 'model'] as const).map((by) => readUsage(mod.state.memory.pool, 'month', by, 'cost')))
    mod.state.memory.isConfirming = false
    if (!agents || !projects || !models) {
      mod.toast.error('oneclaude could not read the usage, so nothing was sent')
      return
    }
    await sessions.current.send({ type: Prompt, text: optimizePrompt(mod.state.memory.pool, agents, projects, models) })
  }
  return (
    <Box flexDirection="column">
      <Text bold>Ask your agent to optimize your usage?</Text>
      <Text dimColor wrap="wrap">We'll send it your last 30 days of usage, by agent, project and model.</Text>
      <Box gap={2}>
        <Button key="optimize-send" variant="primary" onPress={send} label="Ask your agent" />
        <Button key="optimize-cancel" dimColor onPress={() => { mod.state.memory.isConfirming = false }} label="Cancel" />
      </Box>
    </Box>
  )
}

function ChartSection({ table, view }: { readonly table: UsageTable; readonly view: UsageView }): JSX.Element {
  const chart = dailyChart(table, view.units)
  const pad = ' '.repeat(chart.peak.length)
  const span = chart.rows[0]!.length * 2 - 1
  return (
    <Section title="Usage per day, last 30 days">
      {[
        <Box flexDirection="column">
          {chart.rows.map((cells, index) => (
            <Text>
              <Text dimColor>{index === 0 ? chart.peak : pad}</Text>
              {GUTTER}
              {cells.map((cell, day) => {
                const text = day === 0 ? cell : ` ${cell}`
                if (cell === '·') return <Text dimColor>{text}</Text>
                return cell === ' ' ? text : <Text color="claude">{text}</Text>
              })}
            </Text>
          ))}
          <Text dimColor>{`${pad}${GUTTER}${chart.first}${chart.last.padStart(span - chart.first.length)}`}</Text>
        </Box>,
      ]}
    </Section>
  )
}

// LogSection is the last 24 hours of the log, newest first: the time, the
// level, and what happened. The dashboard holds the rest of the week.
function LogSection({ log }: { readonly log: readonly LogEntry[] }): JSX.Element {
  const shown = [...log].reverse().slice(0, LOG_SHOWN)
  return (
    <Section key="log" title="Log">
      {[
        <Box flexDirection="column">
          {shown.map((entry) => (
            <Box gap={2}>
              <Box flexShrink={0}><Text dimColor>{clockOf(entry.at)}</Text></Box>
              <Box flexShrink={0}><Text color={entry.level === 'WARN' ? 'warning' : undefined} dimColor={entry.level === 'INFO'}>{entry.level}</Text></Box>
              <Text wrap="wrap">{entry.text}</Text>
            </Box>
          ))}
          {log.length > LOG_SHOWN ? <Text dimColor>{`${plural(log.length - LOG_SHOWN, 'earlier line')} on the dashboard`}</Text> : null}
        </Box>,
      ]}
    </Section>
  )
}
