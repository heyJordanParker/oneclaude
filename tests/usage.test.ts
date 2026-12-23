import { expect, setDefaultTimeout, test } from 'bun:test'
import { oneclaude } from '../src/mod.js'
import { until } from '../src/status.js'
import { dailyChart, GUTTER, usageLayout, type TableLine } from '../src/usage.js'
import type { Tokens } from '../types/index.js'
import { answered, following, hintLines, pooled, row, status, stored, table, tables, textOf, type SentRecord, usagePane, withUsage } from './helpers.js'

// A slow machine fails no test: only one that hangs reaches this.
setDefaultTimeout(600_000)

test('a status still on its way holds back nothing: the Accounts page opens with the Usage table, and the record goes', async () => {
  const records: string[] = []
  const { tested, pool } = pooled(following, {
    files: stored('oneclaude'),
    other: (url, init) => {
      if (url.endsWith('/session')) records.push(textOf(init?.body ?? ''))
      if (url.includes('usage.json')) return answered(tables['month account']!)
      return { status: 200, ok: true, headers: {}, text: '{"files":[]}' }
    },
  })
  await hintLines(tested)
  await tested.startSession({ source: 'clear', id: 'cleared-session' })
  await tested.type('/accounts')
  await tested.settle()
  expect((await tested.shown.view.lines({ columns: 110 })).join('\n')).toMatch(/All accounts +\$0 +\$0\.01/)
  expect(records.map((record) => (JSON.parse(record) as SentRecord).session)).toEqual(['test-session', 'cleared-session'])
})

test('/accounts shows the last 30 days of usage by account, with the total last in each row', async () => {
  const { tested, asked } = withUsage()
  const pane = await usagePane(tested)
  expect(asked[0]).toContain('usage.json?period=month&by=account&units=cost')
  expect(pane).toMatch(/Period +90 days +30 days +7 days +Yesterday +Today\n/)
  expect(pane).toMatch(/By +Account +Model +Agent +Project +Time\n/)
  expect(pane).toMatch(/Show +Cost +Tokens\n/)
  expect(pane).toMatch(/Input +Output +Cache write +Cache read +Cached +Share +Total\n/)
  expect(pane).toMatch(/turing +\$0 +\$0\.01 +\$0\.70 +\$0 +0% +88% +\$0\.70\n/)
  expect(pane).toMatch(/lamport +\$0 +\$0 +\$0 +\$0\.10 +100% +12% +\$0\.10\n/)
  expect(pane).toMatch(/jarvis( +\$0){4} +0% +\$0\n/)
  expect(pane).toMatch(/All accounts +\$0 +\$0\.01 +\$0\.70 +\$0\.10 +85% +\$0\.80\n/)
  expect(pane.indexOf('Claude accounts')).toBeLessThan(pane.indexOf('Usage'))
  expect(pane.indexOf('Usage per day, last 30 days')).toBeLessThan(pane.indexOf('Log\n'))
})

test('the Usage controls read the table for the chosen period, breakdown and units', async () => {
  const { tested, asked } = withUsage()
  await usagePane(tested)
  await tested.shown.view.press('tab:time')
  const pane = await usagePane(tested)
  expect(asked.at(-1)).toContain('period=month&by=time&units=cost')
  expect(pane).toMatch(/Oct 15( +\S+){5} +2% +\$0\.90\n +Oct 14( +\S+){5} +46% +\$18\n +Oct 3( +\S+){4} +51% +\$20\n/)
  await tested.shown.view.press('tab:tokens')
  await tested.settle()
  expect(asked.at(-1)).toContain('period=month&by=time&units=tokens')
})

test('the By row stays the same for every period, and Time over a day goes by the hour', async () => {
  const { tested, asked } = withUsage()
  await usagePane(tested)
  await tested.shown.view.press('tab:time')
  const before = await usagePane(tested)
  await tested.shown.view.press('tab:today')
  const pane = await usagePane(tested)
  expect(asked.at(-1)).toContain('period=today&by=time&units=cost')
  for (const shown of [before, pane]) expect(shown).toMatch(/By +Account +Model +Agent +Project +Time\n/)
  expect(pane).toMatch(/17:00( +\S+){6}\n +09:00( +\S+){6}\n +All hours/)
})

test('Usage says what Not recorded means when a row has no agent type or project', async () => {
  const { tested } = withUsage()
  await usagePane(tested)
  await tested.shown.view.press('tab:agent')
  const pane = await usagePane(tested)
  expect(pane).toMatch(/Not recorded( +\S+){6}/)
  expect(pane.replace(/\s+/g, ' ')).toContain('Not recorded: requests from before oneclaude recorded agent types and projects, and from conversations whose record never reached the proxy.')
})

test('a wide Usage table puts Cached, Share and Total after the token kinds, each column aligned', () => {
  const layout = usageLayout(tables['month time']!, 'cost', true)
  const text = (line: TableLine): string => line.cells.join(GUTTER)
  expect(text(layout.header)).toMatch(/^ +Input +Output +Cache write +Cache read +Cached +Share +Total$/)
  expect(text(layout.rows[1]!)).toMatch(/^Oct 14 +\$4 +\$2 +\$8 +\$4 +91% +46% +\$18$/)
  for (const line of [...layout.rows, layout.total]) expect(text(line).length).toBe(layout.width)
  expect(layout.rows[2]!.cold).toBe(false)
  expect(usageLayout(tables['month agent']!, 'cost', true).rows[1]!.cold).toBe(true)
})

test('a narrow Usage table keeps the cache, the share and the total, and leaves out the token kinds', () => {
  const layout = usageLayout(tables['month account']!, 'cost', false)
  expect(layout.header.cells.join(GUTTER)).toMatch(/^ +Cached +Share +Total$/)
  expect(layout.rows[0]!.cells.join(GUTTER)).toMatch(/^turing +0% +88% +\$0\.70$/)
})

test('the daily chart stands each day on the baseline, exact to an eighth, with a dot for a day with no request', () => {
  const chart = dailyChart(tables['month account']!, 'cost')
  expect(chart.peak).toBe('$20')
  expect(chart.rows).toHaveLength(4)
  const bottom = chart.rows[3]!
  expect(bottom).toHaveLength(30)
  expect(bottom.filter((cell) => cell === '·')).toHaveLength(27)
  expect([bottom[17], chart.rows[0]![17], chart.rows[0]![28], bottom[29]]).toEqual(['█', '█', '▅', '▁'])
  expect([chart.first, chart.last]).toEqual(['Sep 16', 'Oct 15'])
})

test('Optimize usage asks before it sends this session the last 30 days by agent type, project and model', async () => {
  const { tested } = withUsage()
  await usagePane(tested)
  await tested.shown.view.press('optimize')
  const asking = await usagePane(tested)
  expect(asking).toContain('Ask your agent to optimize your usage?')
  expect(asking).toContain("We'll send it your last 30 days of usage, by agent, project and model.")
  expect(asking).toContain('[ Ask your agent ]  [ Cancel ]')
  expect(tested.shown.prompts).toHaveLength(0)
  await tested.shown.view.press('optimize-cancel')
  expect(await usagePane(tested)).toContain('[ Optimize usage ]')
  await tested.shown.view.press('optimize')
  await tested.shown.view.press('optimize-send')
  const [prompt] = tested.shown.prompts
  expect(prompt).toContain('Optimize my Claude usage')
  expect(prompt).toContain('- explorer: $20 (cache writes $0, cache reads $0, output $20, input $0), 1M tokens')
  expect(prompt).toContain('- Not recorded: $8')
  expect(prompt).toContain('- dotfiles: $0.80')
  expect(prompt).toContain('- Opus 5.5: $39')
  expect(prompt).toContain('Change nothing until I approve.')
  expect(await usagePane(tested)).toContain('[ Optimize usage ]')
})
