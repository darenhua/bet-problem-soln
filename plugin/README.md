# organizer-messenger

The Organizer v3 messenger mod (SPEC.md §5, docs/CONTRACTS.md "Messenger mod ↔ CLI"). It is a Claude Code
plugin with one hooks module. It reaches everything outside itself through `$`, and it never imports Node.

## Run it

```
claude --plugin-dir <repo>/plugin
```

Then, in each session you start by hand:

```
/org-attach <tree-manager|bet-manager|execution|reviewer> [bet-id] [deliverable-id] [--workspace <dir>] [--org <bin/org>] [--force]
```

- The workspace defaults to the session's cwd. The CLI defaults to `<plugin>/../bin/org`.
- A second tree manager needs `--force`. Typing `--force` is your confirmation.
- The binding is written through `org attach … --session <sid>` and kept in `$.store` under `org-binding:<sid>`.

## What it does

| Trigger | Action |
|---|---|
| `save_issue` with `id` and `state` / `duplicateOf` / `team`, in an attached non-manager session | 1. Runs the call once (`next(e)`). 2. Reads `get_issue` (with `stateHistory`) through `$.mcp.call`. 3. Submits a `ticket_state` report with `--dedupe <ticket>:<before>:<after>:<updatedAt>`, then wakes the tree manager. 4. For an execution session with a changed state type, appends a one-paragraph request for a `work` report. |
| The same, when `$.mcp.call` is refused, throws, errors or disagrees with the save result | Appends one line asking the session to call `get_issue` for the ticket. Records state from that observed result, never from prose. |
| `save_issue` without `id` (a create) | Submits a `context` report naming the ticket, with `refs: [{label: <identifier>, uri: <url>}]`. |
| A Bash `org submit` that printed `{ entryId, spooled: false }` | Wakes the tree manager with the CONTRACTS.md text. |
| `/org-report` | Tells the session, through the command's `context`, to write and submit a short factual report. |
| `/org-sync` | 1. Runs `org sync`. 2. Reads the bound deliverable's tickets (from `org read`) with `$.mcp.call` and submits any changed state. 3. Asks the session to read any ticket it could not read. For the tree manager, it asks the session to reconcile pending reports instead. |

When a call fails, or `$.session.send` is refused, or a report is spooled, the original tool result is still returned. The mod adds a one-line note to `context`.

A transition seen again in the same session is not submitted twice: `org-sent:<sid>` keeps one key per ticket. A save that sets the current state again should not be submitted either. The mod assumes, without having verified it, that such a save adds no history entry, so the last entry is more than 10 s older than the save's `updatedAt`. `/org-sync` skips transitions whose dedupe key the workspace already holds. It asks for a work report only for a change this session just made, and it wakes the manager after replaying the spool.

## Files

- `hooks/organizer-messenger.ts`: the hooks.
- `hooks/messenger-core.ts`: pure helpers and texts.
- `hooks/linear.ts`: a byte-identical copy of `src/shell/linear.ts`. A mod loads only files inside its plugin folder. `src/shell/linear.test.ts` checks that the two copies match.
- `tests/messenger.test.ts`: `claude plugin test` tests that fake Linear calls, `$.mcp.call`, `$.process.run` and `$.session.send`.

## Check it

```
claude plugin validate plugin
cd /some/other/folder && claude plugin test <repo>/plugin   # refuses to run from inside the repo
```
