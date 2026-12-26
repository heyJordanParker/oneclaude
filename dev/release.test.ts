import { expect, test } from 'bun:test'
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dir, '..')

const last = `## [1.0.0]

### Added
- The first version.
`

const shipped = `## [1.0.1]

### Fixed
- A shipped fix.
`

test('a release lists its version on main and leaves the changes it does not ship unreleased', async () => {
  const home = await mkdtemp('/tmp/oneclaude-release-')
  const folder = join(home, 'work')
  // Your own git config runs hooks on each commit.
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' }
  const git = async (...args: string[]): Promise<string> => await Bun.$`git ${args}`.cwd(folder).env(env).quiet().text()
  const release = async (): Promise<string> => await Bun.$`bash dev/release.sh`.cwd(folder).env(env).quiet().text()
  const commit = async (subject: string, version: string, changelog: string): Promise<void> => {
    await Bun.write(join(folder, '.claude-plugin/plugin.json'), JSON.stringify({ version }))
    await Bun.write(join(folder, 'CHANGELOG.md'), `# Changelog\n\n${changelog}`)
    await git('add', '-A')
    await git('commit', '-qm', subject)
  }
  const mainHas = async (path: string): Promise<string> => await git('show', `origin/main:${path}`)
  try {
    await mkdir(folder)
    await Bun.$`git init -q --bare ${join(home, 'origin.git')}`.quiet()
    await git('init', '-q', '-b', 'main')
    await git('remote', 'add', 'origin', join(home, 'origin.git'))
    await cp(join(root, 'dev/release.sh'), join(folder, 'dev/release.sh'))
    await cp(join(root, 'dev/changelog.mjs'), join(folder, 'dev/changelog.mjs'))
    await cp(join(root, '.gitattributes'), join(folder, '.gitattributes'))
    await commit('chore: release 1.0.0', '1.0.0', last)
    await git('tag', 'v1.0.0')
    await commit('feat: work on main', '1.0.0', `## [Unreleased]\n\n### Added\n- An unfinished feature.\n\n### Fixed\n- An unfinished fix.\n- A shipped fix.\n\n${last}`)
    await git('switch', '-qc', 'release-1.0.1', 'v1.0.0')
    await commit('chore: release 1.0.1', '1.0.1', `${shipped}\n${last}`)
    await git('tag', 'v1.0.1')
    // The tag cmod publish pushes last, so the script takes 1.0.1 as published.
    await git('tag', 'oneclaude--v1.0.1')
    await git('push', '-q', '--tags', 'origin', 'main', 'release-1.0.1')

    const listed = `# Changelog\n\n## [Unreleased]\n\n### Added\n- An unfinished feature.\n\n### Fixed\n- An unfinished fix.\n\n${shipped}\n${last}`
    await release()
    expect(await mainHas('CHANGELOG.md')).toBe(listed)
    expect(JSON.parse(await mainHas('.claude-plugin/plugin.json'))).toEqual({ version: '1.0.1' })

    await release()
    expect(await mainHas('CHANGELOG.md')).toBe(listed)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}, 60_000)
