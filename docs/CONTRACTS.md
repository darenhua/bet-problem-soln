# Integration contracts (fixed; change only through the parent agent)

Domain shapes: `src/core/types.ts` (Zod). Core functions: `src/core/reduce.ts`, `src/core/select.ts` signatures.
This file pins the seams between the shell, the CLI, the HTTP server, the UI and the messenger mod.

## Workspace location

A workspace is a directory holding `.organizer/`. Every CLI command resolves it in this order:
`--workspace <dir>`, then env `ORG_WORKSPACE`, then the nearest ancestor of the cwd containing `.organizer/`,
then the cwd (only `org init` and `org serve` create `.organizer/`).

```
.organizer/
  workspace.json      # WorkspaceDoc { state, receipts }   (only the server writes it)
  workspace.json.bak  # last-known-good copy, written before each successful rename
  bindings.json       # { bindings: Binding & { workspace: string, attachedAt: ISO }[] }
  server.json         # { port, pid, startedAt } written by the running server, removed on clean exit
  server.lock         # exclusive instance lock (O_EXCL), holds the pid
  pending/            # spool: one <requestId>.json ApplyRequest per report the server could not take
```

Files are created with mode 0600 and the directory 0700.

## HTTP (localhost only, default port 4317, `--port` / `ORG_PORT`)

- `GET /state` → `200 { state: State, spool: number, workspace: <absolute path> }`; with `?since=<revision>&spool=<n>`
  and neither changed → `304`.
- `POST /apply` body `ApplyRequest` → `200 ApplyResult & { replayed: boolean }`, or
  `{ error: { code, message, details } }` with 400 invalid, 403 forbidden, 404 not_found, 409 stale/conflict.
- `GET /` and static assets: the built UI from `dist/`.
- One process serializes all applies; a second `org serve` on the same workspace exits non-zero (lock + port).

## CLI (`bin/org`, `pnpm org …`); every command prints one JSON value on stdout, errors as `{ "error": … }` on stderr with exit 1

| Command | Effect | Stdout |
|---|---|---|
| `org init` | create `.organizer/` with an empty WorkspaceDoc if absent | `{ workspace }` |
| `org serve [--port N]` | run the single-writer server (foreground) | log lines |
| `org read` | State straight from `workspace.json` (no server needed) | `State` |
| `org pending` | `selectPending(state)` | `Entry[]` |
| `org prompt <role> [--purpose p] [--node id] [--bet id] [--deliverable id]` | `renderStartPrompt` | `{ prompt }` (with `--text`, raw text) |
| `org attach <role> [betId] [deliverableId] --session <sid> [--force]` | write the binding; a second tree-manager needs `--force` | `{ binding, replaced? }` |
| `org binding --session <sid>` / `org binding --role tree-manager` | look up a binding | `Binding \| null` |
| `org submit <report.json\|-> [--scope json] [--dedupe key] [--request-id id]` | one `submit` command as the bound actor; if the server is unreachable, spool it | `{ entryId?, revision?, replayed?, spooled: boolean, requestId }` |
| `org apply <batch.json\|->` | an ApplyRequest without `actor` (actor = binding); needs the server | `ApplyResult & { replayed }` |
| `org sync` | replay the spool through the server, oldest first; delete each file only after a 200 | `{ replayed, remaining, errors }` |

Actor resolution for `submit` / `apply` / `attach`: `--session <sid>`, defaulting to `$CLAUDE_CODE_SESSION_ID` (set in
every Bash call inside Claude Code, so a bound session never needs to know its id), looks up `bindings.json`; build-time fixtures may pass
`--as <role>[:betId[:deliverableId]] --session <sid>` instead. With neither, exit 1 ("attach first: /org-attach").
Default `--request-id` for submit: `submit-` + `digest({ sessionId, scope, payload, dedupe })`, so a retried
submit of the same report is idempotent. Default scope: the binding's `betId` / `deliverableId`.

## Messenger mod ↔ CLI

The mod (plugin/) never imports Node modules. It runs the CLI with `$.process.run(["<repo>/bin/org", ...])`
using the workspace path stored at attach time, and passes `--session <its session id>` on every call.
- `/org-attach <role> [bet] [deliverable]` → `org attach … --session <sid>`.
- Ticket transition → `org submit - --dedupe <ticket-id>:<prev-state-id>:<cur-state-id>:<updatedAt>` with a
  `ticket_state` report on stdin; a create (`save_issue` without `id`) → a `context` report whose text names the
  new ticket and whose `refs` hold `{ label: <identifier>, uri: <url> }`.
- After any successful `org submit` (its own or one the agent ran through Bash), it reads the tree manager's
  binding (`org binding --role tree-manager`) and sends
  `Organizer report <entryId> persisted (bet <b>, deliverable <d>, kind <k>). Read pending reports and reconcile using your skills.`

## Ticket transition dedupe

`dedupeKey = "<ticketId>:<before.stateId|none>:<after.stateId>:<after.updatedAt>"` when `updatedAt` is known.
The reducer drops a submit whose `ticket_state` dedupeKey already exists (returns the existing entry id). Without
a timestamp it drops it only if the newest `ticket_state` report for that ticket already has the same `after.stateId`.

## Additions recorded after the build (2026-12-05)

- `submit`: spools when the server is unreachable or answers 5xx (result adds `reason`); a 4xx exits 1 without
  spooling. After a successful live submit it replays the spool (SPEC §4.2) and adds `spoolReplayed`, `spoolRemaining`.
- `sync`: `errors[]` items are `{ file, requestId?, code, message }`; adds `unreachable` when it stops early.
- `org binding` returns the stored record (Binding + `workspace`, `attachedAt`); one binding per session;
  `attach` reports `replaced` when it replaces a tree manager or the same session's earlier binding.
- `org recover [--force]` restores `workspace.json.bak`; refuses while the server holds the lock; keeps the bad
  file as `workspace.json.corrupt-<ts>`.
- `apply` rejects a batch carrying `actor`; requestId from `--request-id`, then the batch, then `apply-<digest>`.
- Errors everywhere: `{ error: { code, message, details } }`. HTTP also uses 403 traversal, 405 method, 413 too
  large, 500 internal (nothing persisted), 503 UI not built.
- The workspace is normally the organizer repo itself (`.organizer/` is git-ignored there), so prompts use
  `cd <workspace> && bin/org …`. Fixture workspaces elsewhere pass `--workspace` or `ORG_WORKSPACE`.
- `ApplyResult` may add `deduped: ID[]` (existing report ids a submit matched) and `labels: { "$name": ID }`;
  `org submit` prints `deduped: boolean`. The mod wakes the manager only for a new, non-replayed, non-deduped entry.
- Batch labels: `entry.add` and `run.freeze` accept `as: "$name"`; a later string in the same batch that is exactly
  `"$name"` becomes the new entry's id. One manager batch can therefore turn a `prototype_review` report into an
  artifact entry, its artifact_review, the adoption and the node evidence (SPEC §3.2).
- `plan_patch.deliverables` is an upsert list: rows named there replace or add rows with the same id; rows not
  named are unchanged. The tree manager turns it into `bet.put` / `deliverable.put`. Reviews never travel in a
  `plan_patch` (BetPatch has no `review`): a `review` report becomes `Bet.review` through the manager's `bet.put`.
- Ticket transition timestamps: `before.updatedAt` / `after.updatedAt` are each state's `startedAt` from
  `stateHistory`, so the dedupe key never changes when the issue is edited later (docs/LINEAR-MCP.md).
