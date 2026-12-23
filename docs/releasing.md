# Releasing

A push to a branch named `release-<version>` releases that version. The branch starts at the last version and holds only finished work, so work on `main` that is still being checked stays out of the version and never holds it back. The [CI workflow](../.github/workflows/ci.yml) tests the push, then runs [`dev/release.sh`](../dev/release.sh). That script runs `cmod publish`, which builds the `oneclaude` program, attaches it to a GitHub release, and points the mod's marketplace at the new version. Claude Code then updates everyone who installed oneclaude.

A push to `main` never releases, and no commit there raises the version. `dev/release.sh` brings the version to `main` after the release.

## Release a version

1. Start the branch at the last version, in a folder of its own:

   ```bash
   git fetch --tags origin
   git worktree add ../oneclaude-release -b release-<version> v<last version>
   ```

2. Pick the commits of each finished change from `main`, oldest first, with `git cherry-pick -x <commit>`. A fix that builds on unfinished work does not apply or fails its tests, and waits for that work. Pick each finished change to `.github/` too, because GitHub runs the branch's own workflow, and `dev/release.sh` with it.
3. Raise `version` in `package.json` and `.claude-plugin/plugin.json`, and `pluginVersion` in `cli/main.go`, to the same number, and add a `## [<version>]` section to `CHANGELOG.md` with what changed for the people who use oneclaude. CI fails when the numbers differ, and `cmod publish` refuses a version without a section.
4. Run `make -C cli -j2 check`, then commit those four files alone.
5. Push with `git push origin HEAD`, and remove the folder with `git worktree remove ../oneclaude-release` once CI has released. Leave the branch on GitHub until then: GitHub lets CI tag and release only a commit whose workflows a branch still holds.

CI runs the tests that need a CLIProxyAPI on Linux, then `make -C cli -j2 check` without them on a Mac, then `dev/release.sh`, which:

1. stops unless the branch is `release-<version>` for the version in `plugin.json`;
2. skips the publish when the tag `oneclaude--v<version>` exists, which `cmod publish` pushes once the release has its files;
3. runs `cmod publish .`, which:
   - builds the mod's release from the committed files `package.json` `files` lists, bundles its hooks, and validates it with `claude plugin validate --strict`;
   - runs `make dist` in `cli/` for every machine `package.json`'s `os` and `cpu` allow, which builds `oneclaude-darwin-arm64`, `oneclaude-darwin-x64`, `oneclaude-linux-arm64`, and `oneclaude-linux-x64`, each with its machine's routing plugin inside it;
   - writes `SHA256SUMS` for the release archive and the program;
   - commits `.claude-plugin/marketplace.json`, tags `v<version>`, creates the GitHub release with every file attached and the version's changelog section as its notes, then pushes the tag `oneclaude--v<version>` with the `release` branch, and the version's own branch last;
4. picks the commit that raised the version and the one that changed `marketplace.json` onto `main`, where Claude Code reads which version is newest.

CI runs on GitHub's Intel Mac. When GitHub has no Mac for it, or loses the Mac halfway, the [rerun workflow](../.github/workflows/rerun-lost-runner.yml) starts the run again by itself, at most twice. It never starts a run again after a step failed.

## Release from your Mac

With Go, zig, Bun, Claude Code, cmod, and `gh` logged in with push access:

```bash
cmod publish --dry-run .
```

The dry run builds the release into a temporary folder and prints what it would release. It changes no tracked file and pushes nothing. It reads only committed files, so run it after the release commit: before it, it refuses with `The committed CHANGELOG.md has no "## [<version>]" section`. Then, in the folder of the version's branch, where `cmod publish .` alone would leave `main` on the last version:

```bash
dev/release.sh
```

It publishes the version and lists it on `main`, exactly as CI does, and needs no CI run. Run it again to finish a release that was cut off, by CI or on your Mac.

## Check a release

```bash
gh release view --repo heyJordanParker/oneclaude
cmod update oneclaude
oneclaude --version
```
