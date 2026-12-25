# A person signs in to an account from a session with no browser

## Request
None of Jordan's posts. The Capability went away with version 0.16.0, and its loss turned up while listing what a person can do with oneclaude. `docs/usage.md` still promises it: "In a session over ssh, or on a Linux machine with no display, they copy the page's link instead and say so". `## Architecture` gives each app the link, and `## Overlaps` says who copies it.

## Related requests
He never wrote about a press over ssh, or about a link that is copied instead of opened. What he wrote about the same buttons and pages, oldest first:

On the link to the dashboard, 10-16. The copied link holds the key, so the page opens signed in:
> can we auto-login users when they click the link? is there functionality like that?

On Manage accounts, 10-16, which became Add account. The link still leads to the login page:
> we either want the manage accounts be add account & link to the oauth login page or something that makes it useful for the user

On a proxy that runs on another machine, 10-28. The buttons stay the same three, and the link holds that machine's name:
> Everything should work AS IS with no changes. We don't want special UI, we don't want new buttons. The setup can stay minimal.

On Herdr, 10-30:
> We're using herdr over SSH as well.

On what the buttons must do, 11-29. No press leads to a password box:
> our fucking UI shouldn't ask for passwords; if I click a button from anywhere in our UI, we should auto-log in; as before

On the dashboard staying in the proxy's own panel, 12-16. The dashboard stays there, and Herdr and the browser app reach it with the same call:
> yes, but the monitoring should work in our herdr-ui and web-ui

On a link to the browser app, 12-20. The panel's link holds the proxy's name on his network whenever Claude Code's settings do:
> wait, give mea fucking TAILSCALE URL, not a fucking localhost URL.

On deleting oneclaude's own Accounts screen, 12-24. This is a Capability that deletion lost:
> any regressions or capabilities we'd lose?

## Problem
A person who runs Claude Code on a server presses Sign in, Add account, or Open dashboard in Accounts. They get the error "This computer has no browser to open the panel in." and no link. They have to go to a computer with a browser and a session, and press it there. Nobody has reported it. Version 0.16.0 is one day old.

### Cause
`openPanel` runs in `oneclaude serve`, the one program that serves every session and app on the computer. It decides from its own environment whether there is a browser. Before 0.16.0 each session did this itself, and copied the link when there was none. The deletion of oneclaude's own Accounts view took that code out, and `openPanel` never answers the link.

The program's environment is the one of whichever session started it. So on a Mac, a program started at the desk opens the page on that Mac for a person who is connected over ssh.

With it taken away: a caller that holds the link copies it, as version 0.15.2 did.
With it back: `openPanel` with `SSH_CONNECTION` set, or on Linux with no display, rejects and answers no link. The build starts with a test that shows it.

## Why
A person keeps their agents running from any computer they are at. A signed-out account takes no conversations until somebody signs it in.

## Goal
none

## Current state
At a computer with a browser, the three buttons open the page, signed in. Over ssh they show an error.

## Solution
oneclaude gives the page's link, and the app the person pressed in opens it or copies it, because only that app knows where the person is.

## User's perspective
Over ssh, a press copies the link, and the person pastes it in the browser in front of them. At a computer with a browser nothing changes. They give up nothing.

The link holds the name of the proxy as Claude Code's settings hold it. Jordan's server and his Mac both name it `devbox:8317`, so a link copied on the server opens on the Mac. A proxy named `127.0.0.1` listens on its own machine only, so its link opens only there, as before 0.16.0.

## UX
A person works on a server over ssh, and an account is signed out. They press Sign in on its row. The toast says "Copied the link to the panel", and under it "Open it in a browser on this computer." They paste the link in their browser and see the login page, signed in to the panel.

This brings back what 0.15.2 did, in its words. No other screen changes.

`UX.md` lists oneclaude's own screens, and none of them changes.

## Architecture
```
Before
the app the person pressed in
└── oneclaude/Pool openPanel({ page })
    └── oneclaude serve: makes the link, looks for a browser in its own environment, opens it, or rejects

After
the app the person pressed in: opens the link, or copies it
└── oneclaude/Pool panelLink({ page }) answers { href }
    └── oneclaude serve: makes the link from the proxy's address and the management key
```
The fault: a program that serves every app on the computer decided where one person's browser is. The rule: oneclaude owns the link, as only it holds the proxy's address and key. The app owns the opening, as only it knows the person's device.

The answer holds the management key, after the `#`, which a browser never sends to a server. Every program of the same user can already read the key's file, so the call gives nobody new access. A caller puts the link in a browser or on the clipboard, and never in a view, a log, or a toast. `docs/pool.md` says so.

1. It copies Jupyter Server, which holds a token, gives a link with the token in it, and leaves the opening to the person when the server runs elsewhere. The answer's shape is the one cmod's own `cmod/Opener` gives, `{ href }`.
2. The filters' Precedent, Envoy, is untouched.
3. The work needs the proxy's address and the key, which oneclaude stores once, and whether the person has a browser here, which their app reads at the press.
4. Today's Architecture does not support it, so the call changes.
5. One call, `panelLink`. `openPanel` goes once no app calls it.

The call reads one small file and asks nothing over the network.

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
Designs: none

## Overlaps
Whether the person has a browser here: `oneclaude serve` and each app both claimed it. The app owns it now.

Three apps call `openPanel` today, and each moves to `panelLink` in its own project:
- cmod-claude-code: Sign in, Add account, and Open dashboard in Accounts. It opens the link, and copies it over ssh or with no display.
- cmod-herdr-ui: its dashboard button.
- cmod-web-ui: its panel button, which today opens the page on the server's computer, also when the person is on another device.

## Plan
1. `panelLink`, its types, and `docs/pool.md`. Released beside `openPanel`, so no app breaks.
2. cmod-claude-code copies the link. The Capability is back.
3. cmod-herdr-ui and cmod-web-ui move to `panelLink`.
4. `openPanel` is deleted.

## Verification
1. `go test ./cmd/oneclaude` in `cli`: with `SSH_CONNECTION` set, `panelLink` answers the dashboard's link with the key and the page, for both pages. With no key saved it answers the panel's own address. An unknown page rejects.
2. `make -C cli -j2 check` passes.
3. In a Claude Code session on a Linux machine with no display: Add account shows the toast, and the copied link opens the panel's login page signed in.

## Done when
- In a Claude Code session over ssh, a press on Add account copies a link that opens the panel's login page signed in: check 3.
- No app calls `openPanel`, and it is gone: `grep -rn openPanel cli types docs/pool.md` finds nothing.

## Revisions
1. The first.
2. Related requests are filled. User's perspective says which name the link holds on Jordan's computers.
