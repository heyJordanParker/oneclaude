import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dir, '..')
const label = 'gui/501/com.claudemodmanager.cmod.cmod'

const serviceOf = async (): Promise<string> => (await Bun.$`launchctl print ${label}`.nothrow().quiet().text()).split('\n').filter((line) => /^\s*(path|program) =/.test(line)).join('\n')

// CI has no cmod service for a dev session to replace.
test.skipIf(process.env['CI'] !== undefined)('a dev session leaves your own cmod serve service and tmux config alone', async () => {
  const home = await mkdtemp('/tmp/oneclaude-session-')
  const programs = join(home, '.local/share/cmod/programs')
  const tmux = ['tmux', '-S', join(home, 'tmux')]
  const before = await serviceOf()
  try {
    await Bun.$`bun ${join(root, 'dev/session.ts')} guard-test --home ${home}`.quiet()
    const launchctl = (await Bun.$`env -i PATH=${programs}:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin sh -c ${'command -v launchctl'}`.text()).trim()
    expect(launchctl).toBe(join(programs, 'launchctl'))
    expect((await Bun.$`${launchctl} print ${label}`.nothrow().quiet()).exitCode).toBe(1)
    expect(await serviceOf()).toBe(before)
    expect((await Bun.$`${tmux} show-options -g -v @continuum-restore`.nothrow().quiet().text()).trim()).toBe('')
  } finally {
    // The tmux server ends with its last program, and wait-for with the server.
    const ended = Bun.spawn([...tmux, 'wait-for', 'ended'], { stdout: 'ignore', stderr: 'ignore' }).exited
    const running = (await Bun.$`${tmux} list-panes -a -F ${'#{pane_pid}'}`.nothrow().quiet().text()).trim().split('\n')
    await Bun.$`kill ${running}`.nothrow().quiet()
    await ended
    await rm(home, { recursive: true, force: true })
  }
}, 600_000)
