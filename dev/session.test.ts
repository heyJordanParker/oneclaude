import { expect, test } from 'bun:test'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dir, '..')
const programs = join(root, '.target/dev/home/.local/share/cmod/programs')
const label = 'gui/501/com.claudemodmanager.cmod.cmod'
const tmux = ['tmux', '-L', 'oneclaude-dev']

const serviceOf = async (): Promise<string> => (await Bun.$`launchctl print ${label}`.nothrow().quiet().text()).split('\n').filter((line) => /^\s*(path|program) =/.test(line)).join('\n')

test.skipIf(process.env['ONECLAUDE_DEV_SESSION'] !== '1')('a dev session leaves your own cmod serve service and tmux config alone', async () => {
  const before = await serviceOf()
  await Bun.$`bun ${join(root, 'dev/session.ts')} guard-test`.quiet()
  try {
    const launchctl = (await Bun.$`env -i PATH=${programs}:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin sh -c ${'command -v launchctl'}`.text()).trim()
    expect(launchctl).toBe(join(programs, 'launchctl'))
    expect((await Bun.$`${launchctl} print ${label}`.nothrow().quiet()).exitCode).toBe(1)
    expect(await serviceOf()).toBe(before)
    expect((await Bun.$`${tmux} show-options -g -v @continuum-restore`.nothrow().quiet().text()).trim()).toBe('')
  } finally {
    await Bun.$`${tmux} kill-server`.nothrow().quiet()
  }
}, 60_000)
