import { Box, Button, Text } from '../../node_modules/@cmodjs/core/ui/elements.js'
import { pace, paceState, percent, plural, PROBLEMS, troublesOf, until, warningOf, type PaceState, type Shown } from '../status.js'
import { poolBar, steppedBar } from './pool-bar.js'
import type { Problem, Reading } from '../../types/index.js'

const PACE_COLORS: Readonly<Record<PaceState, string | undefined>> = {
  on: undefined,
  under: 'success',
  over: 'claude',
  'far-over': 'error',
}

export type Fact = string | { readonly ahead: number }

// factText is the facts as one line of plain text, the width they take.
export function factText(facts: readonly Fact[]): string {
  return facts.map((fact) => (typeof fact === 'string' ? fact : pace(fact.ahead))).join(' · ')
}

// Facts draws the facts on one line, cut at the end, or wrapped between facts,
// so a fact such as "18 agents" never splits across lines.
export function Facts({ facts, color, wrap = 'wrap' }: { readonly facts: readonly Fact[]; readonly color?: string; readonly wrap?: 'wrap' | 'truncate-end' }): JSX.Element {
  const draw = (fact: Fact): JSX.Element | string => {
    if (typeof fact === 'string') return fact
    const paceColor = PACE_COLORS[paceState(fact.ahead)]
    return paceColor === undefined ? pace(fact.ahead) : <Text color={paceColor} dimColor={false}>{pace(fact.ahead)}</Text>
  }
  if (wrap === 'wrap') {
    return (
      <Box flexWrap="wrap" columnGap={1}>
        {facts.map((fact, index) => <Box flexShrink={0}><Text color={color} dimColor={color === undefined}>{index === 0 ? [draw(fact)] : ['· ', draw(fact)]}</Text></Box>)}
      </Box>
    )
  }
  const parts = facts.flatMap((fact, index) => (index === 0 ? [draw(fact)] : [' · ', draw(fact)]))
  return <Text color={color} dimColor={color === undefined} wrap={wrap}>{parts}</Text>
}

// A Line is everything the pool line draws, worked out from the reading, so
// the widget redraws only when something it shows changes: a status that
// moves only the pool's clock, or a bar that glides inside one eighth of a
// cell, leaves it as it was.
export type Line =
  | { readonly kind: 'waiting'; readonly problem: Problem | null }
  | { readonly kind: 'pool'; readonly bar: Shown; readonly facts: readonly Fact[]; readonly warning?: string; readonly troubles: readonly { readonly key: string; readonly text: string }[] }

// shownAhead is the pace as the line shows it: its whole percent, unless that
// would change its color.
function shownAhead(ahead: number): number {
  const points = Math.round(ahead * 100) / 100
  return paceState(points) === paceState(ahead) ? points : ahead
}

export function lineOf(reading: Reading | null, problem: Problem | null, shown: Shown | undefined, now: string | undefined = reading?.status.now): Line {
  if (reading === null || now === undefined) return { kind: 'waiting', problem }
  const status = { ...reading.status, now }
  const { pool } = status
  const facts: Fact[] = pool.known === 0
    ? ['reading accounts', plural(pool.agents, 'agent')]
    : [
        percent(pool.used),
        ...(pool.pace === undefined ? [] : [{ ahead: shownAhead(pool.pace) }]),
        ...(pool.next_refill === undefined ? [] : [`next refill in ${until(pool.next_refill, now)}`]),
        plural(pool.agents, 'agent'),
      ]
  return {
    kind: 'pool',
    bar: steppedBar(shown ?? { used: pool.used, pace: pool.even }),
    facts,
    ...(problem === null ? {} : { warning: warningOf(problem, status) }),
    troubles: troublesOf(status, reading.blocks).map(({ key, text }) => ({ key, text })),
  }
}

export function PoolLine({ line, isOpen, onToggle, onTrouble }: { readonly line: Line; readonly isOpen: boolean; readonly onToggle: () => unknown; readonly onTrouble: (key: string) => unknown }): JSX.Element {
  if (line.kind === 'waiting') return line.problem === null ? <Text dimColor>oneclaude: reading accounts</Text> : <Text color="warning">{`oneclaude: ${PROBLEMS[line.problem]}`}</Text>
  return (
    <Box gap={2}>
      <Box flexShrink={0}>{poolBar(line.bar)}</Box>
      <Box gap={1}>
        <Facts facts={line.facts} wrap="truncate-end" />
        {line.warning === undefined ? null : <Box flexShrink={0}><Text color="warning">{`· ${line.warning}`}</Text></Box>}
        {line.troubles.map((trouble) => (
          <Box flexShrink={0}>
            <Button key={`trouble-${trouble.key}`} plain onPress={() => onTrouble(trouble.key)}>
              <Text color="warning">{`· ${trouble.text}`}</Text>
            </Button>
          </Box>
        ))}
        <Box flexShrink={0}>
          <Button key="accounts" dimColor onPress={onToggle} label={isOpen ? '-' : '+'} />
        </Box>
      </Box>
    </Box>
  )
}
