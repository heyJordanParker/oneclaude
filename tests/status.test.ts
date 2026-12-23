import { expect, setDefaultTimeout, test } from 'bun:test'
import { calendarOf } from '../src/components/weekly-resets.js'
import { CAP_LEFT, CAP_RIGHT, evenOf, glide, momentOf, paceState, until as timeLeft } from '../src/status.js'
import { money, tokenCount } from '../src/usage.js'
import { now, status } from './helpers.js'

// A slow machine fails no test: only one that hangs reaches this.
setDefaultTimeout(600_000)

test('the calendar draws the week as one bar, dark up to now, gray while its quota lasts and faint after, on a line across the lane, in the plugin\'s time', () => {
  const account = { ...status.accounts[0]!, used: 0.94, resets_at: '2026-10-20T19:59:59Z' }
  const wide = calendarOf([account], '2026-10-19T11:46:17.45+03:00', 84)
  expect(wide.days).toBe('Sun 18  Mon 19  Tue 20  Wed 21  Thu 22  Fri 23  Sat 24  Sun 25')
  expect(wide.now).toBe(11)
  expect(wide.lanes[0]).toMatchObject({ reset: 'in 1d 11h', remaining: '6% left', isNearlyEmpty: false })
  expect(wide.lanes[0]!.cells).toEqual([
    { text: '█'.repeat(11), color: 'subtle' },
    { text: '│', color: 'text', background: 'inactive' },
    { text: '███', color: 'inactive' },
    { text: `${'█'.repeat(8)}${CAP_RIGHT}${'╌'.repeat(40)}`, color: 'inactive', isDim: true },
  ])
  const narrow = calendarOf([account], '2026-10-19T11:46:17.45+03:00', 62)
  expect(narrow.days).toBe('Sun  Mon  Tue  Wed  Thu  Fri  Sat  Sun')
  expect(narrow.now).toBe(7)
})

test('a week that opened inside the calendar starts there, and an empty account is faint red from now to its reset', () => {
  const account = { ...status.accounts[1]!, resets_at: '2026-10-25T06:00:00Z' }
  const calendar = calendarOf([account], '2026-10-19T11:46:17.45+03:00', 84)
  expect(calendar.lanes[0]!.cells).toEqual([
    { text: '╌╌╌', color: 'inactive', isDim: true },
    { text: `${CAP_LEFT}${'█'.repeat(7)}`, color: 'subtle' },
    { text: '│', color: 'text', background: 'error' },
    { text: `${'█'.repeat(46)}${CAP_RIGHT}`, color: 'error', isDim: true },
    { text: '╌'.repeat(5), color: 'inactive', isDim: true },
  ])
})

test('an account marks its own even pace', () => {
  expect(evenOf(status.accounts[0]!, now)).toBeCloseTo(1 / 7)
  expect(evenOf(status.accounts[2]!, now)).toBeUndefined()
})

test('a bar glides toward its reading and lands on it', () => {
  let shown = { used: 0, pace: 0 }
  const target = { used: 0.5, pace: 0.3 }
  shown = glide(shown, target)
  expect(shown.used).toBeCloseTo(0.09)
  for (let frame = 0; frame < 60; frame++) shown = glide(shown, target)
  expect(shown).toEqual(target)
})

test('a refill reads in days, then days and hours under 2 days, then hours and minutes under a day', () => {
  const at = (minutes: number): string => new Date(Date.parse(now) + minutes * 60_000).toISOString()
  expect(timeLeft(at(4 * 24 * 60 + 300), now)).toBe('4d')
  expect(timeLeft(at(30 * 60), now)).toBe('1d 6h')
  expect(timeLeft(at(24 * 60), now)).toBe('1d')
  expect(timeLeft(at(5 * 60 + 20), now)).toBe('5h 20m')
  expect(timeLeft(at(180), now)).toBe('3h')
  expect(timeLeft(at(20), now)).toBe('20m')
  expect(timeLeft(at(-1), now)).toBe('now')
})

test('a block names its day only when it ends on another day', () => {
  const noon = new Date(2026, 9, 15, 12, 0).toISOString()
  expect(momentOf(new Date(2026, 9, 15, 14, 5).toISOString(), noon)).toBe('14:05')
  expect(momentOf(new Date(2026, 9, 22, 9, 30).toISOString(), noon)).toBe('Oct 22 09:30')
})

test('a count reads in 3 figures, and dollars in whole dollars from $1', () => {
  expect([1_400_000, 32_700_000, 832_000_000, 1_050_000_000, 999, 0].map(tokenCount)).toEqual(['1.4M', '32.7M', '832M', '1.05B', '999', '0'])
  expect([0, 0.104, 5.4, 1193.2].map(money)).toEqual(['$0', '$0.10', '$5', '$1,193'])
})

test('pace is on within 5%, and far over past 25%', () => {
  expect(paceState(0.04)).toBe('on')
  expect(paceState(-0.1)).toBe('under')
  expect(paceState(0.1)).toBe('over')
  expect(paceState(0.3)).toBe('far-over')
})
