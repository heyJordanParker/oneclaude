# Releasing

A version is `main` as it stands, because only finished work reaches `main`. It goes out from a Mac, because the routing plugin for the Mac needs Apple's compiler. `cmod publish` builds the `oneclaude` program, attaches it to a GitHub release, and points the mod's marketplace at the new version. Claude Code then updates everyone who installed oneclaude.

A push to `main` never releases.

## Release a version

You need Go, zig, Bun, Claude Code, cmod, CLIProxyAPI, and `gh` logged in with push access.

1. Read what `main` gained since the last version:

   ```bash
   git fetch --tags origin
   git log v<last version>..origin/main
   ```

2. On the branch of the release's own thread, raise `version` in `package.json` and `.claude-plugin/plugin.json`, and `pluginVersion` in `cli/main.go`, to the same number. Add a `## [<version>]` section to `CHANGELOG.md` with what changed for the people who use oneclaude, from the messages of those commits. The [CI workflow](../.github/workflows/ci.yml) fails when the numbers differ, and `cmod publish` refuses a version without a section.
3. Run `make -C cli -j2 check`, commit those four files alone, and push the branch. CI tests it on Linux.
4. Look at what the release holds:

   ```bash
   cmod publish --dry-run .
   ```

   It builds the release into a temporary folder and prints what it would release. It pushes nothing.
5. Bring the branch to `main` as every finished thread, once CI passed.
6. On `main`, with nothing uncommitted, release it:

   ```bash
   git pull --ff-only
   cmod publish .
   ```

`cmod publish .`:

- builds the mod's release from the committed files `package.json` `files` lists, bundles its hooks, and validates it with `claude plugin validate --strict`;
- runs `make dist` in `cli/` for every machine `package.json`'s `os` and `cpu` allow, which builds `oneclaude-darwin-arm64`, `oneclaude-linux-arm64`, and `oneclaude-linux-x64`, each with its machine's routing plugin inside it;
- writes `SHA256SUMS` for the release archive and the program;
- commits `.claude-plugin/marketplace.json`, tags `v<version>`, and creates the GitHub release with every file attached and the version's changelog section as its notes;
- pushes the tag `oneclaude--v<version>` with the `release` branch, and `main` last, where Claude Code reads which version is newest.

## Check a release

```bash
gh release view --repo heyJordanParker/oneclaude
cmod update oneclaude
oneclaude --version
```
