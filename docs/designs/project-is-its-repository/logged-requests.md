# How the requests already logged get their repository and worktree

A script names them once, on devbox. It stays with the work's thread and never enters the repository.

## The repository

- A request whose session cmod knows takes that session's repository: 107 of 122 billion tokens since 2026-12-17.
- An older one has no session. It takes a repository when three or more sessions worked in a folder of that name on that day, all in one repository. On requests whose session is known, this named 8,218 million tokens right and 67 million wrong.
- A folder that only ever stood outside a repository keeps its name.
- Any other counts as Not recorded.

## The worktree

The log holds only the last part of the folder. cmod lists each session with the full path of its folder and its checkout, also when that worktree is gone. A path under `worktrees/<name>` or `<repository>-worktrees/<name>` is that worktree. Any other path is the checkout Git names for it.

1. A request takes the checkout of its own session's folder with the logged name.
2. Otherwise it takes the checkout of its repository with the logged name.
3. When no checkout ever had that name, the folder was a subfolder. The request takes the one checkout that folder was seen in, or its session's checkout when Git holds such a subfolder there.
4. When neither says which, the request keeps the logged name, as in `claude-roles/claude-modes`.

An older request with no session takes steps 2 to 4, so it takes no row on a guess.

Tried on the 101 billion tokens step 1 answers, with steps 2 and 3 in its place and the request's own session held out: 75,468 million were right and none wrong. For the other 25,645 million no other session showed that folder, so the trial left them open. The script holds nothing out, and names them by step 1.

## The new log

The script writes a new file while the proxy runs. In the restart that brings the new version, it adds the lines that came since, and the new file takes the old one's place. It starts again when the proxy replaced the log meanwhile. The old file stays as the undo until the numbers are checked.
