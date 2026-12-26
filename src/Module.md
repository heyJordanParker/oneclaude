# The oneclaude mod

The oneclaude mod is the part of oneclaude that runs in each Claude Code session: it starts oneclaude's program, and tells the proxy about the session and its filters. cmod-claude-code draws the usage line and Accounts from that program.

## Public API

- `addFilter` and `removeFilter`: add a filter to the session, or take it out. `addFilter` rejects when the proxy refuses that filter.
- `oneclaude/Filters`: `state()` answers the session's filters as `saved`, the ones oneclaude keeps and brings to the proxy, and `taken`, the ones in the last record the proxy took. `Change` comes each time either list changes.

## Depends on

- cmod: the session's state, `mods.isLoaded`, and `provide`.
- Git: names the checkout a session's folder is in, and its repository.
- The plugin in the proxy: `POST /plugins/oneclaude/session`, as [how it works](../docs/how-it-works.md) describes.
