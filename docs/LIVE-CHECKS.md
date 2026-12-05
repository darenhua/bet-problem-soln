# Live checks (docs/COVERAGE.md U1, U2, U3, U6, U7) and the real sessions

## Automated live checks

```sh
LIVE_TICKET=DRE-6 sh scripts/live-checks.sh
```

It moves a real Linear ticket, so it never runs by default: name a ticket approved for testing (DRE-6 is the
disposable DREAM ticket). The exit trap puts the ticket back in its starting state, also when a check fails. The
script makes and removes a scratch workspace, server (port `LIVE_PORT`, default 4471) and manager session; the real
`.organizer/` is not touched. Every Linear fact comes from the raw tool results in the sessions' stream-json
transcripts (`scripts/live-checks.py`), never from a model's summary.

What it does, with headless `claude -p` sessions and the real Linear MCP:
1. Reads the ticket with `get_issue` (status, url, history length, current state id).
2. Starts the manager: a headless session kept open with stream-json input, bound as tree manager. Each wake
   appears in its transcript, so the script checks it by entry id.
3. Sets up bet B-LIVE with deliverable D-LIVE linking the ticket. Starts an execution session with the mod
   (`--plugin-dir plugin`) and runs `/org-attach execution B-LIVE D-LIVE`.
4. **U1 and U3:** the execution session may use only `save_issue`. It moves the ticket. The script checks:
   - the call ran and `get_issue` was never called, so the mod read the state itself;
   - the tool result ends with the mod's work-report request;
   - `org pending` holds a `ticket_state` whose state ids match Linear's;
   - the manager was woken for that entry;
   - the rendered page (`scripts/page-ticket-status.mjs`, headless Chrome) shows the new status before any reconcile.
5. **U7:** re-saves the same state. The script checks that the call ran, no report was added and `stateHistory` did not grow.
6. **U6:** a separate session without the mod moves the ticket to Done. The script checks that `/org-sync` in the
   execution session records it with Linear's state ids, wakes the manager, and that the page shows Done.
7. **U2:** the execution session runs `bin/org submit <file>` through Bash. The context report must persist, and the
   manager must be woken for it.

Last run: 2026-12-05, exit 0, every check passed, and DRE-6 ended Canceled as it started.

Found by the live runs and fixed: Claude Code refuses a Bash heredoc holding JSON ("Contains brace with quote
character"), which the mod's instructions used to ask for. They now ask for a file written with the Write tool.
Known: on this machine, Bash in a headless session hits a seccomp sandbox error first (`apply-seccomp … nested
userns`). The session then reruns the command with its sandbox disabled, and the script prints a note when it does.
U2 depends on that rerun here.

## Real sessions (phase 08)

The real workspace (this folder) holds the corrected seed tree and outcome bet B-CAP at revision 5. The server runs
with `bin/org serve` (started in the background on 2026-12-05; it does not survive a reboot, so run `bin/org serve` again then); the page is http://127.0.0.1:4317. Two persistent sessions are open in herdr panes beside the build session (session `org`, workspace
`org-prototype`), both started with `claude --plugin-dir plugin`. Each waits at Claude Code's folder-trust prompt, which only
you may answer. No real binding exists until you do. In each pane, type the `/org-attach` command as its own message
(a pasted prompt cannot run a slash command, so the prompt's first line names it as your step), then paste the prompt:

- **Tree manager pane:** done on 2026-12-05 after you allowed the trust answer. The session is bound as tree manager
  (`.organizer/bindings.json`) and reported 0 pending reports at revision 5.
- **Bet manager pane:** bound to B-CAP on 2026-12-05 after you accepted its trust prompt. It is asking you B-CAP's
  open protocol questions (rant, participant, baseline, what counts as correct).

The page has the same prompts behind its copy buttons. Phase 09 starts when you answer B-CAP's open questions
(which rant, who the participant is, the baseline and what counts as correct enough) in the bet-manager session.
