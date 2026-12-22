# The oneclaude mod

The oneclaude mod is the part of oneclaude that runs in each Claude Code session: it shows the pool, and tells the pool about the session and its filters.

## Public API

- `addFilter` and `removeFilter`: add a filter to the session, or take it out. `addFilter` rejects when the pool refuses that filter.
- `oneclaude/Filters`: `state()` answers the session's filters as `saved`, the ones oneclaude keeps and brings to the pool, and `taken`, the ones in the last record the pool took. `Change` comes each time either list changes.

## Depends on

- cmod: the session's state, `mods.isLoaded`, and `provide`.
- The plugin in the proxy: its status, usage, and `POST /plugins/oneclaude/session`, as [how it works](../docs/how-it-works.md) describes.
