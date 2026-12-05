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

Phase 08 was proven live on 2026-12-05: a tree manager and a bet manager for B-CAP were bound in the real workspace.
Then the workspace was reset to empty at the user's request (the old `.organizer/` and the bet manager's `explore/`
are in `.organizer-archive/2026-12-05-before-reset/`; the seed rant is in `rants/01-writing-eval-system.md`).

herdr workspace `organizer` holds four blank `claude --plugin-dir plugin` sessions, named `org-tree-manager`,
`org-bet-manager`, `org-execution` and `org-reviewer`. None is attached. In each, type `/org-attach <role> …` as its
own first message, then paste that role's start prompt from the page (http://127.0.0.1:4317) or `bin/org prompt`.
The server runs in the background; after a reboot, run `bin/org serve` again.
