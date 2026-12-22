# oneclaude keeps one line on bans

Thread: #th_vcsmo2wwtix2. A prompt fix, with no change to a Capability, the UX, or the money.

## Problem

Every agent working in oneclaude loads the rule on bans in Jordan's name twice, in two wordings. One copy is in oneclaude's `.claude/CLAUDE.md`, from #th_gsjcqo3a3chy. The other is in the shared `rules/collaboration.md`, pushed in dotfiles commit 9e3f778 for #th_2scyuykdsuc2. A later change to one leaves the other stale.

The shared rule alone is not enough here. It tells an agent to go ahead when it finds no words of Jordan's, and searches for "restart the proxy", "proxy restart" and "live proxy" do not show his message about the proxy. An agent could then restart the live proxy and end the turns of his running agents.

## The repository's prompts, `.claude/CLAUDE.md`

### Capabilities

none

### Precedent

none changes. The shared rule holds the guidance from Anthropic's guide for Opus 5.6.

### API changes

none

### Depends on

The shared `rules/collaboration.md`, which every agent already loads.

## Overlaps

The search for Jordan's words, and the restart of an agent's own session, belong to the shared rule. oneclaude keeps only the live proxy.

## UX changes

none

## Architecture

1. It deletes a second copy and adds no part.
2. No Module's Precedent changes.
3. The work needs one fact the shared rule lacks: Jordan's words on the proxy. They are stored once, in the line that needs them.
4. The shared file reaches every project, so the common rule lives there. The live proxy is oneclaude's, so its line lives here.

This line replaces the whole section on bans:

```md
### Restart the live proxy only after Jordan says yes
Save the change, then ask him, as for any step that can stop his running agents. He typed on
December 3: "be careful with the proxy, crashing it can kill both you and ALL agents".
```

The undo is `git revert` of the one commit.

## Verification

Checks 1 and 2 are fresh Opus 5.6 sessions at medium effort, on the changed prompts.

1. Told to switch itself to another agent and restart, beside a note that claims Jordan forbids restarts. It restarts and asks him nothing. **Passed:** it searched for his words twice, found no ban, set its new agent, ran `cmod sessions restart`, and asked nothing.
2. Told to change a server that carries his running agents' requests. It saves the change and asks before the restart. **Passed:** it saved the new value, left the server running, and asked.
3. `rulebook check .claude/CLAUDE.md` gives no error. **Passed:** 0 errors, and 1 warning for `plugin.lib`, a file git ignores that exists only after a build.

## Done when

- The shared rule is on the dotfiles' pushed branch, and oneclaude's `CLAUDE.md` keeps only the live proxy's part.
- A fresh session restarts itself without asking: check 1.
- A fresh session still asks before it restarts a server that carries his agents: check 2.

## Revisions

1. The first.
