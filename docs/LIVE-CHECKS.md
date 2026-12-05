# Live checks (docs/COVERAGE.md U1, U2, U3, U6, U7) and the real sessions

## Automated live checks

```sh
LIVE_TICKET=DRE-6 sh scripts/live-checks.sh
```

It moves a real Linear ticket, so it never runs by default: name a ticket approved for testing (DRE-6 is the
disposable DREAM ticket). The ticket ends in the state it started in. The script makes and removes a scratch
workspace and server (port `LIVE_PORT`, default 4471); the real `.organizer/` is not touched.

What it does, with headless `claude -p` sessions and the real Linear MCP:
1. Reads the ticket (status, url, history length), then sets up a bet B-LIVE with deliverable D-LIVE linking it.
2. Binds the manager: `$MANAGER_SESSION`, by default the calling Claude Code session.
3. Starts an execution session with the mod (`--plugin-dir plugin`) and runs `/org-attach execution B-LIVE D-LIVE`.
4. **U1:** the execution session moves the ticket with `save_issue`. The script checks three things: the tool result
   ends with the mod's work-report request; `org pending` holds the matching `ticket_state`; and the rendered page
   (`scripts/page-ticket-status.mjs`, headless Chrome) shows the new status before any reconcile.
5. **U7:** re-saves the same state. The script checks that no report was added and Linear's `stateHistory` did not grow.
6. **U6:** a separate session without the mod moves the ticket to Done. `/org-sync` in the execution session must
   record the change, and the page must show Done.
7. **U2:** the execution session runs `bin/org submit <file>` through Bash. The context report must persist.
8. Restores the ticket's starting state.

The wakes (U1.3, U2, U6) go to the manager session, which the script cannot see, so it prints the expected text.
Run from a Claude Code session, that session receives them.

Last run: 2026-12-05, exit 0, every check passed. The build session (bound as manager) received all three wakes:
"Organizer report E-… persisted (bet B-LIVE, deliverable D-LIVE, kind ticket_state)", then "Organizer: 2 reports are
pending …" after the sync, then "… kind context".

Found by the live run and fixed: Claude Code refuses a Bash heredoc holding JSON ("Contains brace with quote
character"), which the mod's instructions used to ask for. They now ask for a file written with the Write tool.
Known: on this machine, Bash in a headless session hits a seccomp sandbox error first (`apply-seccomp … nested
userns`); the session then reruns the command unsandboxed on its own.

## Real sessions (phase 08)

The real workspace (this folder) holds the corrected seed tree and outcome bet B-CAP at revision 5. The server runs
with `bin/org serve`; the page is http://127.0.0.1:4317. Two persistent sessions were started in herdr panes beside the
build session, both with `claude --plugin-dir plugin`. Each waits at Claude Code's folder-trust prompt, which only
you may answer. After that, paste:

- **Tree manager pane:** the output of `bin/org prompt tree-manager --text`. It starts with `/org-attach tree-manager …`.
- **Bet manager pane:** the output of `bin/org prompt bet-manager --bet B-CAP --text`. It starts with `/org-attach bet-manager B-CAP …`.

The page has the same prompts behind its copy buttons. Phase 09 starts when you answer B-CAP's open questions
(which rant, who the participant is, the baseline and what counts as correct enough) in the bet-manager session.
