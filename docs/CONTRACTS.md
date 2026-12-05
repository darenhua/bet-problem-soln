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
  server.lock         # exclusive instance lock, holds "<pid> <token>" (see the audit additions)
  pending/            # spool: one <requestId>.json { spooledAt, seq, request } per report the server could not take
  pending/rejected/   # spooled requests the server answered with a 4xx (never retried)
```

Files are created with mode 0600 and the directory 0700.

## HTTP (localhost only, default port 4317, `--port` / `ORG_PORT`)

- `GET /state` → `200 { state: State, spool: number, workspace: <absolute path>, instance: string }`; with
  `?since=<revision>&spool=<n>&instance=<id>`, the same server instance and nothing changed → `304`.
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
| `org submit <report.json\|-> [--scope json] [--dedupe key] [--request-id id]` | one `submit` command as the bound actor; replays a non-empty spool first; if the server is unreachable or answers 5xx, spool it | `{ entryId?, revision?, replayed?, deduped?, spooled: boolean, requestId, reason?, spoolReplayed?, spoolRemaining?, spoolEntryIds?, spoolErrors? }` (see "submit order") |
| `org apply <batch.json\|->` | an ApplyRequest without `actor` (actor = binding); needs the server | `ApplyResult & { replayed }` |
| `org sync` | replay the spool through the server, oldest first (by `seq`); delete each file only after a 200; a 4xx moves it to `pending/rejected/` | `{ replayed, remaining, errors }` |

Actor resolution for `submit` / `apply` / `attach`: `--session <sid>`, defaulting to `$CLAUDE_CODE_SESSION_ID` (set in
every Bash call inside Claude Code, so a bound session never needs to know its id), looks up `bindings.json`; build-time fixtures may pass
`--as <role>[:betId[:deliverableId]] --session <sid>` instead. With neither, exit 1 ("attach first: /org-attach").
Default `--request-id` for submit: `submit-` + `digest({ sessionId, scope, payload, dedupe })`, so a retried
submit of the same report is idempotent. Default scope: the binding's `betId` / `deliverableId`.

## Messenger mod ↔ CLI

The mod (plugin/) never imports Node modules. It runs the CLI with `$.process.run(["<repo>/bin/org", ..., "--workspace", <ws>])`
using the CLI path and workspace stored at attach time.

- `--session <its session id>` goes only on the calls whose command reads it: `org attach` and `org submit`.
  `org read`, `org pending`, `org sync` and `org binding --role tree-manager` get none (the CLI refuses flags a
  command does not read). `org pending` is workspace-wide by design: the tree manager reconciles every report.
- `/org-attach <role> [bet] [deliverable]` → `org attach … --session <sid>`.
- Ticket transition → `org submit - --dedupe <ticket-id>:<prev-state-id>:<cur-state-id>:<updatedAt>` with a
  `ticket_state` report on stdin; a create (`save_issue` without `id`) → a `context` report whose text names the
  new ticket and whose `refs` hold `{ label: <identifier>, uri: <url> }`.
- Wakes go to the tree manager's binding (`org binding --role tree-manager`) through `$.session.send`, at most one
  per submit, never to the session itself. The single-report wake text is
  `Organizer report <entryId> persisted (bet <b>, deliverable <d>, kind <k>). Read pending reports and reconcile using your skills.`
  The pending wake (from `org pending`) is that text for one pending report, or
  `Organizer: <n> reports are pending (oldest <id>). Read pending reports and reconcile using your skills.` for several;
  nothing is sent when nothing is pending.
- A submit's wake, for the mod's own submits and for an `org submit` the agent ran through Bash:
  - a new entry (not `replayed`, not `deduped`, not `spooled`) → the single-report wake. For the mod's own submit
    the kind is the report it sent and the scope its binding; for a Bash submit the kind, bet and deliverable come
    from the persisted entry (`org read`), falling back to a kind visible in the command (else `unknown`) and the
    binding when the read fails;
  - a `replayed`, `deduped` or `spooled` entry → no wake;
  - the output (or, on exit 1, the error details) shows `spoolReplayed > 0` → instead, one pending wake: the
    replay-first persisted older reports even when the live report was then spooled or rejected;
  - a Bash submit that failed with no readable `{ "error": … }` in its output → the pending wake (the replay may
    have persisted reports the mod cannot see). The Bash error result has no typed stderr; the mod reads the CLI's
    error JSON from the result `text`, which holds what the command printed.
- Submits the mod makes inside `/org-sync` never wake individually. `/org-sync` runs `org sync`, records changed
  states of the bound deliverable's tickets (skipping dedupe keys the workspace already holds), then sends one
  pending wake. For a tree-manager session it asks the session to reconcile pending reports instead.
- Notes (one line each, added to the tool result's `context`; the original result is always kept):
  - spooled: says why, from `reason`: "the local server was unreachable" or "the local server answered an error
    (server error <status>: …)", then `spooled (<requestId>); run /org-sync once it is up.`; it adds
    "<n> older spooled report(s) were persisted first." when `spoolReplayed > 0`, else "The tree manager was not woken.";
  - any spool item the replay moved to `pending/rejected/` (`spoolErrors[]` items with `rejected`; the 5xx item
    that stopped a replay stays queued and is not counted) → "<k> older spooled report(s) were rejected by the
    server and moved to pending/rejected/ (<code>: <message>)", on its own line or inside the spooled / failed note;
  - a failed submit after a replay → the failure plus the same spool facts; `/org-sync`'s summary counts rejected items.

## Ticket transition dedupe

`dedupeKey = "<ticketId>:<before.stateId|none>:<after.stateId>:<after.updatedAt>"` when `updatedAt` is known.
The reducer drops a submit whose `ticket_state` dedupeKey already exists (returns the existing entry id). Without
a timestamp it drops it only if the newest `ticket_state` report for that ticket already has the same `after.stateId`.

## Additions recorded after the build (2026-12-05)

- `submit`: spools when the server is unreachable or answers 5xx (result adds `reason`); a 4xx exits 1 without
  spooling. When the spool is not empty it replays the spool first (SPEC §4.2) and adds `spoolReplayed`,
  `spoolRemaining`; see "submit order" below.
- `sync`: `errors[]` items are `{ file, requestId?, code, message, status?, rejected? }`; adds `unreachable` when it
  stops early (see the sync bullet below).
- `org binding` returns the stored record (Binding + `workspace`, `attachedAt`); one binding per session;
  `attach` reports `replaced` when it replaces a tree manager or the same session's earlier binding.
- `org recover [--force]` restores `workspace.json.bak`; refuses while the server holds the lock; keeps the bad
  file as `workspace.json.corrupt-<ts>`.
- `apply` rejects a batch carrying `actor`; requestId from `--request-id`, then the batch, then `apply-<digest>`.
- Errors everywhere: `{ error: { code, message, details } }`. HTTP also uses 403 traversal, 405 method, 413 too
  large (code `too_large`), 500 internal (nothing persisted), 503 UI not built.
- The workspace may be the organizer repo itself (`.organizer/` is git-ignored there) or any directory made with
  `org init --workspace <dir>`. Prompts therefore name the CLI by its absolute path and the workspace by flag:
  `<orgBin> <command> --workspace <ws>` (see "Additions recorded after the second review").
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

## Additions recorded after the audit (2026-12-05); these supersede the lines above where they differ

- `GET /state` instance: the 200 body adds `instance: string`, a random id fixed for the server process's
  lifetime (a new one on every start). `304` is allowed only when the query has `instance=<id>` equal to the
  current id, and `since=<revision>` (and `spool=<n>` when given) unchanged. A missing or different `instance`
  always gets a `200`, so a page kept open across a restart, `org recover`, or another workspace's server on the
  same port reloads. Clients send back the `instance` from their last `200`.
- `submit` order: when the spool is not empty, `submit` first replays it (oldest first, as `org sync` does) and
  only then posts the live report, so the live report gets the highest seq. If that replay stops early
  (unreachable or 5xx), the live report is not posted; it is spooled behind the others
  (`{ spooled: true, requestId, reason, spoolReplayed, spoolRemaining }`). If the live request was itself in the
  spool, its replayed result is the submit's result (no second post). `spoolReplayed`/`spoolRemaining` appear
  whenever the spool was non-empty.
- Spool files: `pending/<requestId>.json` (same file name rule) now holds an envelope
  `{ spooledAt: ISO, seq: number, request: ApplyRequest }`. The queue is ordered by `seq` (then file name), not
  mtime: `seq = max(now in µs, highest existing seq + 1)` on the first spool of a requestId, kept when the same
  requestId is spooled again, so a retry never moves it. Files written before the envelope (a bare
  `ApplyRequest`) are still read, ordered by their mtime in µs.
- `sync`: a 4xx answer can never succeed, so the file moves to `pending/rejected/<name>` as
  `{ rejectedAt, status, error, original }`, is reported in `errors[]` with `status` and `rejected: <path>`, and
  sync continues; an unreadable spool file is moved there too (no `status`). Only an unreachable server or a 5xx
  stops sync early (the 5xx item is in `errors[]` and stays in the spool; `unreachable` names the reason).
  `rejected/` is not counted in `spool`.
- `413`: a body over 8 MiB is read and discarded to its end, then answered
  `413 { error: { code: "too_large", … } }` (the code was `invalid` before), so the client receives it. `submit`
  treats it like any 4xx: exit 1, not spooled.
- Receipts: `Receipt` may add `deduped: ID[]` and `labels: { "$name": ID }`, stored only when the first apply
  returned them; a replayed apply (same requestId) returns the same `ApplyResult`. Receipts without them stay valid.
- `server.lock` holds `"<pid> <token>"` (pid first; the token is new per acquisition). A stale lock (dead pid) is
  renamed away to `server.lock.stale-<pid>-<rand>`, checked to be the content that was judged stale (if a racing
  server's fresh lock was moved instead, it is linked back and this start fails `locked`), then the new lock is
  created exclusively (the full content is written to a temp file and hard-linked into place, so the lock is never
  visible empty). A server removes the lock only while it still holds its own token.

## Additions recorded after the second review (2026-12-05); these supersede the lines above where they differ

- Strict flags: every command refuses a flag it does not read with exit 1 and
  `{ "error": { "code": "invalid", "message": "unknown flag --<x> for <cmd>", "details": [] } }`, checked before the
  workspace is resolved. Global: `--workspace`, `--help`. Per command: `serve --port`; `prompt --purpose --node --bet
  --deliverable --text`; `attach --session --force`; `binding --session --role`; `submit --session --as --scope
  --dedupe --request-id`; `apply --session --as --request-id`; `recover --force`; `init`, `read`, `pending`, `sync`
  take none. A value flag without a value is still `--<x> needs a value`.
- Replay-first never hides what it did. Whenever the spool was non-empty, `submit`'s output carries
  `spoolReplayed`, `spoolRemaining`, `spoolEntryIds` (the entry ids the replay's 200s returned) and, when any item
  failed, `spoolErrors` (items shaped like `sync`'s `errors[]`; rejected ones have `rejected`, a 5xx one that
  stopped the replay has none). When the live report then gets a 4xx (exit 1, not spooled) or cannot be spooled
  (`spool_failed`), the error's `details` (string[]) keep the server's details and add `spoolReplayed: <n>`,
  `spoolRemaining: <n>`, `spoolEntryIds: <JSON array>` and, when any, `spoolErrors: <JSON array>`.
- Write-time single writer: before every workspace write the server checks that `server.lock` still holds exactly
  its own `"<pid> <token>"` (re-checked once after 100 ms, so a racing takeover's rename-and-put-back is not
  fatal). If not, the apply is answered `500 { error: { code: "lock_lost", … } }`, nothing is persisted, and
  `org serve` logs and exits 1 (it removes its own `server.json`, never the lock). Replayed applies write nothing
  and still answer. This covers what acquisition cannot: three servers racing for one stale lock, or a crash
  between a takeover's rename and its put-back.
- Lock creation without hard links: when `link(2)` fails with `EPERM`, `ENOTSUP`/`EOPNOTSUPP`, `EXDEV` or `ENOSYS`,
  the lock is created with `O_EXCL` directly and the full content written and fsynced. An empty or unparseable
  lock (not `"<pid> <16 hex>"` or a bare `"<pid>"`) younger than 10 s is live (`locked`); an older one is stale.
- Prompts: `PromptInput` adds `orgBin?: string`, the absolute path of `bin/org`; prompts use
  `<orgBin> <command> --workspace <ws>` (paths with unsafe characters single-quoted); the `/org-attach` line carries
  `--workspace <ws>` too. Without `orgBin` they fall back to `cd <ws> && bin/org <command>`. `org prompt` passes its own `bin/org`. `GET /state`'s 200 body adds `orgBin: <absolute path>`;
  the UI passes it to `renderStartPrompt` (an older server without it gets the `cd` fallback). The mod's own texts
  quote the workspace and CLI paths the same way.
- Review evidence must belong to the bet: a `supported` or `rejected` `Bet.review` must cite at least one strong
  evidence entry of this bet: a run whose snapshot names it, an observation whose run does, or a `results` /
  `prototype_review` report or `artifact` / `artifact_review` entry scoped to it (scope `betId`, or a deliverable of
  it). A `review` report never counts: it is the verdict, not evidence for it. Another bet's evidence
  may be cited beside it but never decides the verdict. Node promotion has no such rule (the skills own it).

## Linear model and the four flows (2026-12-05); these supersede the lines above where they differ

- **Bet = Linear initiative.** `Bet.linearInitiative {id,url,name}`; Linear puts only projects under an initiative, so the
  bet's explore tickets live in `Bet.exploreProject {id,url,name}` ("<bet title> · explore") as `Bet.exploreTickets`.
  `Bet.resultsSheetUrl` is the Claude artifact URL of the bet's empty results sheet. These are links: changing them never
  bumps `planVersion`. Concurrent bets each have their own initiative (no cycles).
- **Deliverable = Linear project.** `Deliverable.title` is its one-liner, `Deliverable.linearProject {id,url,name}` the
  project holding its `tickets`. Status is `exploring | implementing | ready`; old data's `specified` reads as `implementing`.
- **Transitions the reducer refuses** (at `apply`, and at `submit` for a `bet_proposal` / `plan_patch` that could never be
  committed): a deliverable leaving `exploring` without its `linearProject`, at least one ticket and a non-empty `title`; an
  outcome bet moving from `explore` to `execute` or `review` without `resultsSheetUrl`; any bet leaving `explore` while one
  of its deliverables has no one-liner `title`. A new bet starts in `explore`, and a
  bet may be proposed with one-liners only (titles, empty spec fields, empty protocol).
- **Carrier.** The bet manager reports every Linear id/URL and the results sheet in a `plan_patch` (`patch` for the bet's
  fields, `deliverables[]` for each row); the tree manager applies it with `bet.put` / `deliverable.put`.
- **`/org-sync`** also lists each tracked project's issues (`list_issues {project}`): a deliverable binding tracks its
  project, a bet binding every deliverable project plus the explore project. A ticket found in a project but not linked is
  submitted once as a `context` report (dedupe key `linear-discovered:<project>:<ticket>`), then every tracked ticket is
  read with `get_issue`. Creates of a project, an initiative or a ticket in a project are recorded as `context` reports.
- **Results and reviews** must be scoped to an existing bet; a `supported` / `rejected` review must cite evidence from
  that bet at submit. For `bet-manager --purpose next-bet`, `betId` is the previous bet: the prompt attaches `<new-bet-id>`.
- **Transcripts.** Both managers read the user's own messages from a prototype's Claude Code sessions with
  `scripts/user-turns.mjs <repo>` (beside `bin/org`): those are intent; code and Claude's replies only show what exists.
- **Page.** The tree shows each node's stage ladder and what its branch has reached; the bet list shows proposed bets;
  each bet has the outcome bet tracker (initiative, results sheet, explore project, and per deliverable its one-liner,
  pipeline step, project and nested tickets with their latest Linear status, done/total) and the review/handoff section.
