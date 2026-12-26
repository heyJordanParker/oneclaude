// Git's merge driver for CHANGELOG.md while dev/release.sh lists a version on main. Git merges a
// changelog as lines of text, so main's unreleased entries and the version's section conflict. This
// moves the version's section into main's changelog and takes its entries out of Unreleased.
import { readFileSync, writeFileSync } from 'node:fs'

const [mainFile, releaseFile, version] = process.argv.slice(2)
const sectionsOf = (file) => readFileSync(file, 'utf8').split(/^(?=## \[)/m)
const isVersion = (section) => section.startsWith(`## [${version}]`)
const isUnreleased = (section) => section.startsWith('## [Unreleased]')

const released = sectionsOf(releaseFile).find(isVersion)
if (!released) throw new Error(`The release's changelog has no "## [${version}]" section`)
const main = sectionsOf(mainFile).filter((section) => !isVersion(section))

const shipped = new Set(released.split('\n').filter((line) => line.startsWith('- ')))
const waiting = main.filter(isUnreleased).map((section) => {
  const groups = section.split(/^(?=### )/m).map((group) => group.split('\n').filter((line) => !shipped.has(line)).join('\n'))
  return groups.filter((group) => !group.startsWith('### ') || group.includes('\n- ')).join('')
}).filter((section) => section.includes('\n- '))

const start = main[0].startsWith('## [') ? 0 : 1
writeFileSync(mainFile, [...main.slice(0, start), ...waiting, released, ...main.slice(start).filter((section) => !isUnreleased(section))].join(''))
