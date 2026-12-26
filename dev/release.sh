#!/usr/bin/env bash
# Releases the version of the release-<version> branch checked out here, and lists it on main, where
# Claude Code reads the newest version. It runs on a Mac, because the plugin for the Mac needs Apple's
# compiler, and a second run finishes what the first one left.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

version=$(node -p "require('./.claude-plugin/plugin.json').version")
branch=$(git branch --show-current)
[ "$branch" = "release-$version" ] || { echo "The branch is ${branch:-detached}, and version $version releases only from release-$version." >&2; exit 1; }

# cmod pushes this tag once the release has its files, so a release cut off before it runs again.
git fetch --quiet --tags --force origin
if git rev-parse -q --verify "refs/tags/oneclaude--v$version" > /dev/null; then
  echo "$version is released already"
else
  cmod publish .
fi

# main may be checked out in another folder, so its new commits are made on no branch. A commit picked
# from main names its original there, and main has it already.
last=$(git describe --tags --abbrev=0 --match 'v*' --exclude "v$version" "v$version")
git fetch --quiet origin main
git checkout --quiet --detach FETCH_HEAD
merge_changelog=(-c "merge.changelog.driver=node dev/changelog.mjs %A %B $version")
git "${merge_changelog[@]}" cherry-pick --empty=drop $(git rev-list --reverse --invert-grep --grep='^(cherry picked from commit' "$last..v$version" -- .claude-plugin)
git push origin HEAD:main || { git fetch --quiet origin main && git "${merge_changelog[@]}" rebase FETCH_HEAD && git push origin HEAD:main; }
git checkout --quiet "$branch"
echo "main lists $version"
