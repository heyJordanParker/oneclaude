# How the requests already logged get their repository and worktree

A script names them once, on devbox. It stays with the work's thread and never enters the repository.

- A request whose session cmod knows takes that session's repository: 107 of 122 billion tokens since 2026-12-17.
- An older one has no session. It takes a repository when three or more sessions worked in a folder of that name on that day, all in one repository. On requests whose session is known, this named 8,218 million tokens right and 67 million wrong.
- Its worktree is the checkout of that repository with the logged folder's name. When no checkout has that name, the folder was a subfolder, and it takes its session's checkout.
- A folder that only ever stood outside a repository keeps its name.
- Any other counts as Not recorded.

The script writes a new file while the proxy runs. In the restart that brings the new version, it adds the lines that came since, and the new file takes the old one's place. It starts again when the proxy replaced the log meanwhile. The old file stays as the undo until the numbers are checked.
