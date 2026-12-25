# A person signs in to an account from a session with no browser

## Request
None of Jordan's posts. The Capability went away with version 0.16.0, and its loss turned up while listing what a person can do with oneclaude. `docs/usage.md` still promises it. `## Architecture` gives each screen the link, and `## Overlaps` says who opens or copies it.

## Related requests
He never wrote about a press over ssh, or about a link that is copied. On the same buttons and pages, oldest first:

10-16. The link holds the key, so the page opens signed in:
> can we auto-login users when they click the link? is there functionality like that?

10-16. This button became Add account, and still leads to the login page:
> we either want the manage accounts be add account & link to the oauth login page or something that makes it useful for the user

10-26 and 10-30. `## User's perspective` says what a press does there, and which case stays open:
> I'm using this as a Dev machine through ssh from now on

> We're using herdr over SSH as well.

10-28. The buttons stay the same three, and the link holds the proxy's machine:
> Everything should work AS IS with no changes. We don't want special UI, we don't want new buttons. The setup can stay minimal.

11-29. No press leads to a password box:
> our fucking UI shouldn't ask for passwords; if I click a button from anywhere in our UI, we should auto-log in; as before

12-20, on the browser app. The link holds the proxy's name on his network:
> wait, give mea fucking TAILSCALE URL, not a fucking localhost URL.

12-24, on deleting oneclaude's own Accounts screen. This Capability went with it:
> any regressions or capabilities we'd lose?

## Problem
A person who runs Claude Code on a server presses Sign in, Add account, or Open dashboard in Accounts. They get the error "This computer has no browser to open the panel in." and no link. They have to press it in a session at a computer with a browser. Nobody has reported it yet.

### Cause
`openPanel` runs in `oneclaude serve`, the one program that serves every session and app on the computer. It looks for a browser in its own environment, which is the one of whichever session started it. When it finds none, it rejects and answers no link. Before 0.16.0 each session did this itself and copied the link.

A session's environment has the same fault: it is the one the session started in. So the choice can't move into a rule each app writes for itself.

With it taken away: a caller that holds the link copies it, as version 0.15.2 did.
With it back: `openPanel` with `SSH_CONNECTION` set, or on Linux with no display, rejects and answers no link. The build starts with a test that shows it.

## Why
A person keeps their agents running from any computer they are at. A signed-out account takes no conversations until somebody signs it in.

## Goal
none

## Current state
At a computer with a browser, the three buttons open the page, signed in. Over ssh they show an error.

## Solution
oneclaude gives the page's link. The screen the person pressed in opens it as it opens every other link, so no app writes a rule of its own for this one.

## User's perspective
On a server, a press copies the link, and the person pastes it in the browser in front of them. It makes no difference how or when the session started, because a server has no display. At a computer with a browser nothing changes. They give up nothing.

The link holds the name of the proxy as Claude Code's settings hold it. Jordan's server and his Mac both name it `devbox:8317`, so a link copied on the server opens on the Mac. A link to a proxy named `127.0.0.1` opens only on its own machine, as before 0.16.0.

One case stays as it was in 0.15.2: a person connected over ssh to a Mac, in a session started at its desk or in any Herdr terminal. Herdr takes the ssh variables out of every terminal it starts, so cmod reads the session as local, and the page opens on that Mac. Every link of every mod does this, because the rule is cmod's. Nobody has met it, so cmod's orchestrator leaves it as it is until somebody does. This design accepts that gap. If cmod changes its rule, these buttons follow with no change here.

## UX
A person works on a server over ssh, and an account is signed out. They press Sign in on its row. The toast says "Copied the link", and under it "Paste it in your browser." They paste it and see the login page, signed in to the panel.

What each screen does at a press, today and after:

1. **Accounts in Claude Code**, Sign in, Add account, and Open dashboard. Over ssh or on Linux with no display: an error today, the copied link after. At a computer with a browser: the page opens, today and after. This is what 0.15.2 did, with cmod's toast for every link in place of oneclaude's own.
2. **Herdr's window**, the dashboard icon and the usage line. The page opens in the browser of the computer that shows the window, today and after. Over ssh a person sees Herdr's terminals and not its window, so it has no such button.
3. **The browser app**, Sign in, Add account, and the dashboard. Today the page opens on the computer that runs the server, and the app names that computer. After, it opens in a new tab of the browser the person pressed in, signed in. Jordan's words of 11-29 and 12-20 point to it, but he never asked for it by name, so cmod-web-ui's orchestrator brings it to him in its own thread. Until then the browser app keeps `openPanel` and today's result.

`UX.md` lists oneclaude's own screens, and none of them changes.

## Architecture
```
Before
a screen: Claude Code, Herdr, or the browser app
└── oneclaude/Pool openPanel({ page })
    └── oneclaude serve: makes the link, looks for a browser in its own environment, opens it, or rejects

After
a screen: opens the link by its one rule for every link
├── Claude Code: cmod opens it, or copies it and says so
├── Herdr: its window opens it
└── the browser app: a new tab
    each asks oneclaude/Pool panelLink({ page }), which answers { href }
    └── oneclaude serve: makes the link from the proxy's address and the management key
```
The fault: a program that serves every app decided where one person's browser is. The rule: oneclaude owns the link, as only it holds the proxy's address and key, and the screen owns the opening.

In Claude Code that rule stands in cmod, behind a Button's `href`. An `href` is part of what a view draws, so it can't hold this link: the drawing goes to other apps and to `cmod ui draw`. cmod therefore gets one ask: a Button's `onPress` may answer `{ href }`. A press in the terminal opens it by the same rule, and a press sent from Herdr or the browser app gives it to that app to open. A failure then names no link, because today's error holds the whole address.

The answer holds the management key after the `#`, which a browser never sends to a server. Every program of the same user can already read the key's file, so nobody gains access. `docs/pool.md` tells a caller to put the link only in a browser or on the clipboard.

1. It copies Jupyter Server: a token inside a link, which the person opens when the server runs elsewhere. The answer has the shape of cmod's own `cmod/Opener`, `{ href }`.
2. Envoy, the filters' Precedent, is untouched.
3. The work needs the proxy's address and key, which oneclaude stores once, and where the person is, which only the screen can know.
4. Today's Architecture does not support it, so the call changes.
5. One call, `panelLink`. `openPanel` goes once no app calls it.

## The oneclaude program, `cli/cmd/oneclaude`
### Capabilities
```diff
- A person can sign in to an account from a session with no browser. (not built)
+ A person can sign in to an account from a session with no browser.
```
Every other line stays as [Capabilities.md](../../../Capabilities.md) holds it.
### Precedent
The program has no Precedent.md. For this call it copies [Jupyter Server](https://jupyter-server.readthedocs.io/en/latest/operators/security.html).
### API
`oneclaude/Pool`:
```diff
  status()
  usage({ period, by, units, project })
  retry({ account })
  reset({ account })
- openPanel({ page })
+ panelLink({ page })   answers { href }
  optimizePrompt()
  Change
```
### Depends on
- CLIProxyAPI
- cmod: provides the interface

## Related work
Decisions: [everything works the same when the proxy runs on another machine](../../architecture/decisions/0006-the-proxy-can-run-on-another-machine.md). The link holds that machine's name.
Designs: `one-app-runs-your-agents`, in the dotfiles repository, which waits on Jordan. There the model gateway owns accounts, so it answers this link in oneclaude's place. The screens keep the opening, each by its one rule for links.

## Overlaps
Whether to open or copy a link: `oneclaude serve` and cmod both claimed it. Each screen owns it now, which for Claude Code is cmod.

## Plan
1. `panelLink`, its types, and `docs/pool.md`. Released beside `openPanel`, so no app breaks.
2. cmod lets a Button's `onPress` answer `{ href }`.
3. cmod-claude-code answers the link. The Capability is back.
4. cmod-herdr-ui moves to `panelLink`. Then cmod-web-ui, once Jordan approves its new tab.
5. `openPanel` is deleted.

## Verification
1. `go test ./cmd/oneclaude` in `cli`: with `SSH_CONNECTION` set, `panelLink` answers the dashboard's link with the key and the page, for both pages. With no key saved it answers the panel's own address. An unknown page rejects.
2. `make -C cli -j2 check` passes.
3. In a Claude Code session on a Linux machine with no display: Add account shows "Copied the link", and the copied link opens the panel's login page signed in.

## Done when
- In a Claude Code session over ssh, a press on Add account copies a link that opens the panel's login page signed in: check 3.
- No app calls `openPanel`, and it is gone: `grep -rn openPanel cli types docs/pool.md` finds nothing.

## Revisions
4. A press sent from another app gives the link to that app. The case of a Mac reached over ssh is an accepted gap, since cmod changes its rule only once somebody meets it.
3. Each screen's one rule for links decides, UX lists all three screens, and the one app's owners are named. Refused in 2: a rule in each app that reads the session's environment.
2. Related requests are filled. User's perspective says which name the link holds on Jordan's computers.
1. The first.
