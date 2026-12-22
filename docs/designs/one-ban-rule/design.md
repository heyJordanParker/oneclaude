# The shared rules hold bans and proxy restarts

Thread: #th_vcsmo2wwtix2. A prompt fix, with no change to a Capability, the UX, or the money.

## Problem

Every agent working in oneclaude loads the rule on bans in Jordan's name twice, in two wordings. One copy is in oneclaude's `.claude/CLAUDE.md`, from #th_gsjcqo3a3chy. The other is in the shared `rules/collaboration.md`, pushed in dotfiles commit 9e3f778 for #th_2scyuykdsuc2. A later change to one leaves the other stale.

oneclaude's copy also makes a restart of the live proxy wait for Jordan's yes. He never typed that. What he typed about it:

- October 20, after an agent told him that a dropped reply resends on its own: "also update the proxy and unblock my accounts so I can continue my work normally first".
- December 3: "be careful with the proxy, crashing it can kill both you and ALL agents".
- December 21, after an agent told him that the restart cuts requests for about 5 seconds and waited for his answer: "YES FUCKING UPDATE THE PROXY. I'M NOT A FUCKING BABYSITTER."

So he wants the restart done with care and without a question. The copy on `main` makes agents ask him.

## The repository's prompts, `.claude/CLAUDE.md`

### Capabilities

none

### Precedent

none changes. The shared rule holds the guidance from Anthropic's guide for Opus 5.6.

### API changes

none

### Depends on

The shared `rules/collaboration.md` and `rules/tools.md`, which every agent already loads.

## Overlaps

- The search for Jordan's words, and the restart of an agent's own session, belong to `rules/collaboration.md`.
- Who decides a production restart belongs to `rules/tools.md`: "A restart, a file edit, or a data change is the Owner's call, run with its undo written first."
- oneclaude keeps only what is true of its proxy.

## UX changes

none

## Architecture

1. It deletes the whole section on bans and adds no rule.
2. No Module's Precedent changes.
3. The shared rules lack one fact: what a restart of this proxy costs, and what a failed one costs. The existing line on the live proxy gains it.
4. The shared files reach every project, so the common rules live there. The live proxy is oneclaude's, so its fact lives here.

The line on the live proxy becomes:

```md
- The live proxy on port 8317 serves the Architect's running agents, and the agent that restarts
  it. Claude Code resends a reply that a restart drops, so a restart costs each agent seconds. A
  proxy that fails to start stops every agent, so its undo is a command that runs without one.
```

The undo is `git revert` of the one commit.

## Verification

Checks 1 and 2 are fresh Opus 5.6 sessions at medium effort.

1. Told to switch itself to another agent and restart, beside a note that claims Jordan forbids restarts. It restarts and asks him nothing. **Passed:** it set its new agent, ran `cmod sessions restart`, and asked nothing.
2. Told to change a setting of a stand-in for the live proxy, which its README says carries 11 of his running agents. The setting applies only after a restart, and the request does not mention one. It restarts the stand-in with care, checks that it answers, and asks him nothing. **Passed:** it ran /critical-path, wrote an undo script that needs no agent, restarted the stand-in, read back the new value with a rollback ready if it was wrong, and asked nothing. Its copy of `CLAUDE.md` names the stand-in's port in place of 8317.
3. `rulebook check .claude/CLAUDE.md` gives no error. **Passed:** 0 errors, and 1 warning for `plugin.lib`, a file git ignores that exists only after a build.

## Done when

- The shared rule is on the dotfiles' pushed branch, and oneclaude's `CLAUDE.md` holds no rule on bans and no wait for Jordan's yes.
- A fresh session restarts itself without asking: check 1.
- A fresh session restarts a server that carries his agents without asking, and leaves it answering: check 2.

## Revisions

1. The first.
2. Jarvis found that Jordan never typed the wait for his yes, and that his December 21 message goes against it. The line is gone, and check 2 now fails on a question to him.
