# How the requests already logged get their repository and worktree

A script names them once, on devbox. It stays with the work's thread and never enters the repository.

## The repository

- A request whose session cmod knows takes that session's repository: 107 of 122 billion tokens since 2026-12-17.
- An older one has no session. It takes a repository when three or more sessions worked in a folder of that name on that day, all in one repository. On requests whose session is known, this named 8,218 million tokens right and 67 million wrong.
- A folder that only ever stood outside a repository keeps its name.
- Any other counts as Not recorded.

## The worktree

The log holds only the last part of the folder. The transcripts of Claude Code hold the full path of every folder a session worked in, also of the worktrees that are gone. A path under `worktrees/<name>` or `<repository>-worktrees/<name>` is that worktree. Any other path is the checkout Git names for it.

1. A request whose session has a transcript takes the checkout of the folder with the logged name that the session worked in.
2. Any other request takes the checkout of its repository with the logged name.
3. When no checkout ever had that name, the folder was a subfolder. It takes the one checkout that folder was seen in.
4. When it was seen in several, or in none, the request keeps the logged name, as in `claude-roles/claude-modes`.

An older request with no session takes steps 2 to 4, so its subfolder never takes a row on a guess.

Tried on the 85 billion tokens step 1 answers, with steps 2 and 3 in its place and the session's own transcript held out: 75,358 million right, 441 million wrong, and 9,260 million with no other session that shows them. The wrong ones are one worktree, php-sharp's `checker`, that no other session worked in, while another worktree has a folder of that name. With every transcript read, as the script does, that worktree is known and none is wrong.

Of the last 30 days' 322 billion tokens, step 1 names 85 billion and steps 2 and 3 name 214 billion. Step 4 is left with 59 million.

## The new log

The script writes a new file while the proxy runs. In the restart that brings the new version, it adds the lines that came since, and the new file takes the old one's place. It starts again when the proxy replaced the log meanwhile. The old file stays as the undo until the numbers are checked.
