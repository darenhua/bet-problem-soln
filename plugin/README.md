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
| `save_issue` with `id` and `state` / `duplicateOf` / `team`, in an attached non-manager session | 1. Runs the call once (`next(e)`). 2. Reads `get_issue` (with `stateHistory`) through `$.mcp.call`. 3. Submits a `ticket_state` report with `--dedupe <ticket>:<before>:<after>:<updatedAt>` (the `updatedAt` is the current state's `stateHistory` `startedAt`), then wakes the tree manager. 4. For an execution session with a changed state type, appends a one-paragraph request for a `work` report, only when the submit made a new entry (or spooled it), never when it was deduped or replayed. |
| The same, when `$.mcp.call` is refused, throws, errors or disagrees with the save result | Appends one line asking the session to call `get_issue` for the ticket. Records state from that observed result, never from prose, with the same no-op check against the save's `updatedAt` and the same work-report rule. |
| `save_issue` without `id` (a create) | Submits a `context` report naming the ticket, with `refs: [{label: <identifier>, uri: <url>}]`. |
| A Bash `org submit` that printed `{ entryId, spooled: false }` (not replayed, not deduped) | Reads the entry with `org read` and wakes the tree manager with the CONTRACTS.md text, taking the kind, bet and deliverable from the entry (the submit output carries no kind). If the read fails, the kind comes from the command text (else `unknown`) and the scope from the binding. |
| `/org-report` | Tells the session, through the command's `context`, to write and submit a short factual report. |
| `/org-sync` | 1. Runs `org sync`. 2. Reads the bound deliverable's tickets (from `org read`) with `$.mcp.call` and submits any changed state, without a wake per report. 3. Asks the session to read any ticket it could not read. 4. Runs `org pending --session <sid>`; if anything is pending, sends the tree manager one wake: the CONTRACTS.md text for a single report, or a count for several. So a wake that was refused earlier is sent again. For the tree manager, it asks the session to reconcile pending reports instead. |

When a call fails, or `$.session.send` is refused, or a report is spooled, the original tool result is still returned. The mod adds a one-line note to `context`.

A transition seen again in the same session is not submitted twice: `org-sent:<sid>` keeps one key per ticket. A save that sets the current state again should not be submitted either. The mod assumes, without having verified it, that such a save adds no history entry, so the last entry is more than 10 s older than the save's `updatedAt` (live check blocked on the user: docs/COVERAGE.md U7). The check runs on the mod's own read and on the session's fallback read. `/org-sync` skips transitions whose dedupe key the workspace already holds. It asks for a work report only for a new transition this session's own save made. Its wake depends on `org pending`, not on the replay count, which includes requests the server had already applied.

## Known limits

- **Spooled transitions still ask for a work report.** A transition this session's own save made still asks for a work report when the report is spooled. The CLI cannot dedupe a spooled report, but the change is the session's own. This is deliberate.
- **False "work report missing" after `/org-sync`.** The page flags an execution session's state-type change that no later work report names. A change the session only observed through `/org-sync` (made elsewhere) is flagged too, because the entry does not record whether the session made it. The tree manager clears it with a `recorded` ack or a short work report.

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
