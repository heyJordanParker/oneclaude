# Releasing

A version goes out from a branch named `release-<version>`, by [`dev/release.sh`](../dev/release.sh) on a Mac, because the routing plugin for the Mac needs Apple's compiler. The branch starts at the last version and holds only finished work, so work on `main` that is still being checked stays out of the version and never holds it back. The [CI workflow](../.github/workflows/ci.yml) tests each push to the branch on Linux. The script runs `cmod publish`, which builds the `oneclaude` program, attaches it to a GitHub release, and points the mod's marketplace at the new version. Claude Code then updates everyone who installed oneclaude.

A push to `main` never releases, and no commit there raises the version. `dev/release.sh` brings the version to `main` after the release.

## Release a version

You need Go, zig, Bun, Claude Code, cmod, CLIProxyAPI, and `gh` logged in with push access.

1. Start the branch at the last version, in a folder of its own:

   ```bash
   git fetch --tags origin
   git worktree add ../oneclaude-release -b release-<version> v<last version>
   ```

2. Pick the commits of each finished change from `main`, oldest first, with `git cherry-pick -x <commit>`. A fix that builds on unfinished work does not apply or fails its tests, and waits for that work. Pick each finished change to `.github/` and `dev/` too, because the release runs the branch's own workflow and script.
3. Raise `version` in `package.json` and `.claude-plugin/plugin.json`, and `pluginVersion` in `cli/main.go`, to the same number, and add a `## [<version>]` section to `CHANGELOG.md` with what changed for the people who use oneclaude. Write it from the messages of the commits you picked, and name nothing else. CI fails when the numbers differ, and `cmod publish` refuses a version without a section.
4. Run `make -C cli -j2 check`, then commit those four files alone.
5. Push with `git push origin HEAD`, and wait until CI passes on that commit.
6. Look at what the release holds:

   ```bash
   cmod publish --dry-run .
   ```

   It builds the release into a temporary folder and prints what it would release. It changes no tracked file and pushes nothing. It reads only committed files, so before the commit of step 4 it refuses with `The committed CHANGELOG.md has no "## [<version>]" section`.
7. Release it. `cmod publish .` alone would leave `main` on the last version:

   ```bash
   dev/release.sh
   ```

   Run it again to finish a release that was cut off.
8. Remove the folder with `git worktree remove ../oneclaude-release`.

`dev/release.sh`:

1. stops unless the branch is `release-<version>` for the version in `plugin.json`;
2. skips the publish when the tag `oneclaude--v<version>` exists, which `cmod publish` pushes once the release has its files;
3. runs `cmod publish .`, which:
   - builds the mod's release from the committed files `package.json` `files` lists, bundles its hooks, and validates it with `claude plugin validate --strict`;
   - runs `make dist` in `cli/` for every machine `package.json`'s `os` and `cpu` allow, which builds `oneclaude-darwin-arm64`, `oneclaude-linux-arm64`, and `oneclaude-linux-x64`, each with its machine's routing plugin inside it;
   - writes `SHA256SUMS` for the release archive and the program;
   - commits `.claude-plugin/marketplace.json`, tags `v<version>`, creates the GitHub release with every file attached and the version's changelog section as its notes, then pushes the tag `oneclaude--v<version>` with the `release` branch, and the version's own branch last;
4. picks the commit that raised the version and the one that changed `marketplace.json` onto `main`, where Claude Code reads which version is newest. `CHANGELOG.md` merges with no conflict, because only the commit that raises a version changes it.

## Check a release

```bash
gh release view --repo heyJordanParker/oneclaude
cmod update oneclaude
oneclaude --version
```
