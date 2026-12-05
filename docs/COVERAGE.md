# Test coverage map (SPEC §10.1, §8.1, §10)

Each SPEC claim is split into atomic, numbered claims, and each claim is mapped to a check.

How to read the Check column:
- **Test names in quotes** are the `it(...)`/`test(...)` titles in the named file; in `test/examples.test.ts` some titles are built from the file name and line, shown with `…`. Each title is prefixed with its `describe` block where that helps find it.
- **(proposed)** marks a test that does not exist yet.
- **MANUAL:** a person or agent checks it by hand and records the result.
- **BLOCKED ON USER:** it needs the user's live accounts, sessions or real people.

Files: `src/core/core.test.ts` (reducer), `src/core/select.test.ts` (selectors and prompts), `src/shell/shell.test.ts` (json, server, CLI), `src/shell/linear.test.ts` and `plugin/tests/messenger.test.ts` (mod), `test/skills.test.ts`, `test/examples.test.ts`, `test/e2e.test.ts` (phase 07, exists), `test/fixture-roles/` (phase 05 role runs).

## Blocked on the user (do these with the user present)

Step-by-step for U1, U2, U6 and U7: `docs/LIVE-CHECKS.md` (its setup batch was checked against the reducer on 2026-12-05).

| # | Claim | Why it needs the user |
|---|---|---|
| U1 | A live Linear ticket status change in an attached session persists a `ticket_state` report and wakes the manager (§10 phase 06; 6.8) | Needs a user-authorized disposable DREAM ticket or an existing legitimate task; never mutate live tickets for tests without approval. DRE-6 was verified on 2026-12-05 for the MCP calls only, not for the mod. |
| U2 | Two manually started Claude Code sessions attach; one reports and the other is woken (§10 phases 03 and 06; 5.3, 5.4) | `$.session.send` itself is proven (docs/SPIKE.md: a headless session woke an interactive one, `isDelivered: true`). The mod's `/org-sync` pending wake from a headless session to an interactive one is proven live with the real mod (docs/SPIKE.md "Live run of the real mod"). Still open: the Bash `org submit` → wake path between two real sessions. On this machine, Bash inside a headless test session fails with a seccomp error (`apply-seccomp … nested userns`), and the auto-mode check denied running that session unsandboxed, so it was not run. Run it in two interactive sessions (`/sandbox` may need adjusting). |
| U3 | The mod installs and runs against the installed Claude Code types: `tool.call` fires on Linear MCP calls, `$.mcp.call` works inside the hook, and an instruction can be added after a tool result (§5, §11 spike; phase 06) | The spike proved the mechanics (docs/SPIKE.md): `tool.call` fires on Linear MCP calls, `$.mcp.call get_issue` works inside the hook without re-triggering it, and an instruction can be added after a tool result. The real organizer-messenger mod has now run live: `/org-attach`, `/org-sync`, the CLI calls and the wake (docs/SPIKE.md "Live run of the real mod"). Still open: the hook on a status-changing `save_issue` (U1). The mod typechecks against the installed 2.1.337 types (`pnpm test:plugin`). |
| U4 | The real seed comes from the user's own rant and opportunities, which the user approves before the single manager commits it (phase 08) | `fixtures/demo-rant.md` is the user's own handwritten note, transcribed as a demo input. It was seeded only in fixture workspaces (test/fixture-roles), never in the real `.organizer/`. Committing a real tree needs the user's approval of the proposal. |
| U5 | A real peer uses the writing-agent flow, genuine evidence is recorded, and the bet is reviewed, advanced or revised (phase 09) | Needs a real person and session. |
| U6 | `/org-sync` observes a change made in Linear's web UI (6.7) | Needs a real ticket changed outside Claude Code. |
| U7 | A no-op save (setting the state a ticket already has) adds no `stateHistory` entry, so the no-op guard holds live (6.4) | The guard rests on this unverified assumption (plugin/README.md, docs/LINEAR-MCP.md "How the mod uses them" step 4). Checking it means saving a real ticket: needs a user-approved disposable DREAM ticket. |

## §10.1 Required tests

### 1. Tree validity

| # | Atomic claim | Check |
|---|---|---|
| 1.1 | A valid seed with mixed node kinds is accepted | core.test.ts "seed and tree invariants > seeds a mixed tree into an empty workspace atomically, with change entries"; "the shipped seed is valid with mixed node kinds and three concurrent bets"; examples.test.ts "examples/seed-state.json > passes the reducer invariants (validate)" |
| 1.2 | A parent cycle is rejected | core.test.ts "rejects a parent cycle and a dangling reference, leaving state unchanged" |
| 1.3 | A dangling reference is rejected | core.test.ts "rejects a parent cycle and a dangling reference, leaving state unchanged" |
| 1.4 | Root and node identity stay stable across a move and a correction | core.test.ts "keeps root and identity stable across a move and a correction" |
| 1.5 | A dependency cycle created by explicit prerequisites is rejected | core.test.ts "rejects an explicit dependency cycle" |
| 1.6 | Bet scope and evidence must refer to the same root | core.test.ts "bet scope and evidence must refer to the same root" |
| 1.7 | Cross-root moves and dependencies are rejected | core.test.ts "rejects a move or dependency across roots (cross-root out of scope)" |
| 1.8 | Cross-root output-bet support is rejected | core.test.ts "1.8 rejects an output bet that supports a deliverable under a different root (cross-root support is out of scope)" |

### 2. Bets

| # | Atomic claim | Check |
|---|---|---|
| 2.1 | An outcome bet seeds its four rows (person, communication, flow, CTA) atomically | core.test.ts "applies an outcome bet with its four rows atomically; server assigns planVersion and startSeq"; "rejects an outcome bet missing one of the four rows (whole batch)" |
| 2.2 | An output bet seeds one artifact row | core.test.ts "allows an output bet with one artifact row, overlapping scopes, and rejects a recursive support cycle" |
| 2.3 | Several overlapping active bets coexist | core.test.ts (same test as 2.2); select.test.ts "selectBets > returns all three concurrent bets with kind, phase, scope titles and readiness" |
| 2.4 | A recursive support cycle is rejected | core.test.ts (same test as 2.2) |
| 2.5 | Close, reopen and review are independent per bet | core.test.ts "close / reopen / review are independent per bet and closing needs a review" |
| 2.6 | An artifact is adopted only by explicit entry ID, with explicit evidence | core.test.ts "adopts an artifact by explicit entry id; ready requires real evidence; ticket status alone is not readiness"; examples.test.ts "03-reconcile-tree.md replays in order without rejection" |
| 2.7 | A parent is never auto-verified | core.test.ts "never promotes a parent because children are green; technical verification goes through an internal output-check run" |
| 2.8 | Stage, readiness and supported/rejected verdict evidence must be strong (artifact, artifact_review, run, observation, results/review/prototype_review report) and from the same root | src/core/core.adversarial.test.ts "D9 ticket status alone is not artifact evidence for \"prototyped\""; "D10 an execution (work) report alone does not make a deliverable ready"; "D5 node evidence must come from the same root (cross-root evidence rejected)"; examples.test.ts "03: a stage change citing only the ticket_state report is rejected (progress is not evidence)"; "04-verify-node.md replays in order without rejection" (internal run + output_check as evidence) |

### 3. Plan versions, runs and observations

| # | Atomic claim | Check |
|---|---|---|
| 3.1 | planVersion changes only for a material design change | core.test.ts "planVersion bumps once per batch only for material design change"; "a client-supplied planVersion is ignored" |
| 3.2 | A frozen run stays byte-for-byte unchanged after later design edits | core.test.ts "a frozen run stays byte-for-byte unchanged after later design edits" |
| 3.3 | Observations use only the run's frozen question and metric IDs | core.test.ts "observations must use the run's frozen question/metric ids; unknown is null; corrections supersede without deleting"; examples.test.ts "… refers only to fixture nodes, bets, deliverables, questions and metrics" |
| 3.4 | Unknown measurements are null | core.test.ts (same as 3.3); examples.test.ts "09-fill-results.md:… Report" (the M1 metric is null) |
| 3.5 | No invented IDs | core.test.ts (same as 3.3); "refuses to freeze against a stale planVersion (no reconstruction from a newer plan)"; examples.test.ts reference checks |
| 3.6 | Corrections supersede without deleting | core.test.ts (same as 3.3); select.test.ts "keeps superseded observations, marked, grouped by kind under their frozen run" |

### 4. Reports, reconciliation and idempotency

| # | Atomic claim | Check |
|---|---|---|
| 4.1 | An execution report cannot mutate canonical entities | core.test.ts "an execution report cannot mutate canonical entities" |
| 4.2 | One manager consumes several reports and commits changes and acks together | core.test.ts "one manager consumes several reports and commits changes + acks together"; examples.test.ts "03: the Done ticket promotes nothing past prototyped, the flow row is not ready, other bets are untouched" |
| 4.3 | A report arriving mid-reconciliation makes the manager's write stale and rejected | core.test.ts "a report arriving mid-reconciliation makes the manager write stale; the new report is retained"; shell.test.ts "stale expectedRevision returns 409 and leaves state unchanged; the queue keeps working" |
| 4.4 | The new report is kept | core.test.ts (same as 4.3) |
| 4.5 | The manager reloads and rebases after a stale rejection | test/e2e.test.ts "phase 07: complete loop through server + CLI > runs the whole loop" (step 5: stale apply rejected, report kept, reload and retry succeeds); the reconcile-tree skill's Commit heading tells the manager to do this |
| 4.6 | A duplicate request does not duplicate evidence or state changes | core.test.ts "duplicate request ids replay; a different payload under the same id conflicts"; shell.test.ts "submit, duplicate submit is not duplicated, pending and read" |
| 4.7 | A duplicate notification or ticket event does not duplicate evidence | core.test.ts "ticket transition dedupe: same key or same observed state without timestamp is not duplicated; later transitions are kept"; plugin/tests/messenger.test.ts "the same transition seen again in the session is not submitted twice"; "a deduped submit after the mod's own read asks for no work report and wakes nobody"; "fallback: a deduped submit asks for no work report and wakes nobody" |
| 4.8 | A rejected command leaves state unchanged | core.test.ts "a rejected command leaves state unchanged (whole batch)" |

### 5. Persistence, delivery and hooks

| # | Atomic claim | Check |
|---|---|---|
| 5.1 | A process restart restores state, receipts and pending entries | shell.test.ts "restart restores state, receipts and pending reports" |
| 5.2 | A failed write does not expose partial JSON | shell.test.ts "a failing rename leaves the old workspace.json intact and no temp file behind"; "a write that fails mid-way leaves no partial file" |
| 5.3 | When the manager is unavailable, the sender sees that and the report stays pending | shell.test.ts "spools while the server is down; sync replays exactly once"; select.test.ts "pending = reports with no ack, oldest first; …"; plugin/tests/messenger.test.ts "a spooled submit says so and wakes nobody" (nothing replayed); "Bash: a replay stopped by a 5xx says \"server error\", not \"unreachable\", and wakes for the persisted ones"; "Bash: a live 4xx after a replay that persisted spooled reports still wakes the manager from `org pending`"; "no tree manager attached: a note, no send"; "/org-sync wakes the manager when an earlier wake was refused"; "/org-sync sends one short wake for several pending reports"; "/org-sync skips a transition the workspace already holds" (an already-applied replay wakes nobody); BLOCKED ON USER: U2 |
| 5.4 | Spooled reports replay after reattach | shell.test.ts "spools while the server is down; sync replays exactly once"; "sync moves a 4xx-rejected request to pending/rejected/ and goes on; a 200 replayed is deleted"; "a live submit replays older spooled reports first, so it commits last"; "a live 4xx after replay-first exits 1 with the spool facts in details"; plugin/tests/messenger.test.ts "Bash: a live report after a replay sends one wake from `org pending`, and names rejected spool items"; BLOCKED ON USER: U2 for the live reattach |
| 5.5 | A missing work report is shown explicitly | select.test.ts "work report missing clears only with a later work report naming the ticket"; "blockers include needs_followup reports, missing work reports and reported blockers"; known limit: a change seen only through `/org-sync` is also flagged (plugin/README.md "Known limits") |
| 5.6 | No recursive Bash hooks: the mod's own `org` and `get_issue` calls do not retrigger it | plugin/tests/messenger.test.ts "a get_issue nobody asked for records nothing"; docs/SPIKE.md (live: the mod's own `$.mcp.call get_issue` did not re-trigger the hook); the `$.process.run` half has no test |
| 5.7 | The original command runs exactly once | plugin/tests/messenger.test.ts "a state change: next once, authoritative read, ticket_state submit with the contract dedupe key, manager woken"; "an unattached session: next once, nothing else" |

### 6. Linear MCP adapter

| # | Atomic claim | Check |
|---|---|---|
| 6.1 | A transition comes only from an authoritative tool result | linear.test.ts "deriveTransition > real DRE-6: In Progress -> Canceled, before/after from the last two stateHistory entries"; "no stateHistory (a read without it) gives no transition"; "a read whose top-level status disagrees with the last entry is stale: no transition" |
| 6.2 | An unrelated call gives no false transition | linear.test.ts "classifyLinearCall > other Linear tools and non-Linear tools are ignored"; "save_issue with id but no state-changing field is ignored"; "get_issue is a read; the real tool.call e classifies"; plugin/tests/messenger.test.ts "a non-state Linear call is ignored" |
| 6.3 | A failed call gives no false transition | linear.test.ts "error results, non-JSON and missing identifier give null"; "crossCheck: real save result agrees with the read; a mismatch or error does not"; plugin/tests/messenger.test.ts "a failed save (isError) emits nothing and returns the error untouched" |
| 6.4 | A no-op call gives no false transition | Covered for the synthetic case only (a fixture whose last history entry predates the save): linear.test.ts "no false transitions > a no-op save (state set to the current one) is not fresh: its last entry predates the save"; plugin/tests/messenger.test.ts "a no-op save (state already current, history entry old) submits nothing"; "fallback: the session's own get_issue after a no-op save gets the same freshness check and records nothing"; "a history entry that repeats the same state is not a transition"; BLOCKED ON USER: U7 for live verification that Linear adds no history entry on a no-op save |
| 6.5 | A create call gives no false transition, only a create record | linear.test.ts "save_issue without id is a create (real create args)"; "parseCreateResult > parses the real create result"; plugin/tests/messenger.test.ts "a create submits a context report with the ticket ref" |
| 6.6 | Completed, canceled and reopened are told apart by state type | linear.test.ts "completed vs canceled vs reopened > classifies by state type"; "a display name alone never makes a completion"; "meaningful: any type change; not: same state, same type, unknown after" |
| 6.7 | A manual sync observes external changes | plugin/tests/messenger.test.ts "/org-sync replays the spool, reads linked tickets itself and records a changed state"; "/org-sync without $.mcp.call asks the session to read the tickets"; BLOCKED ON USER: U6 |
| 6.8 | Real smoke test on a user-authorized disposable ticket or existing legitimate task | BLOCKED ON USER: U1 |
| 6.9 | No live ticket is created or modified for tests without approval | MANUAL: review of test code (no Linear MCP mutation in automated tests); the phase-05 bet-manager runs made no Linear calls (REVIEW.md; their reports say so); the only live Linear mutations in this build were creating DRE-6 and moving it Todo → In Progress → Canceled, which the user asked for as proof that Claude Code can make, read and update tickets (docs/LINEAR-MCP.md); automated tests fake every Linear call; the specify-deliverables skill's Tickets heading requires user authorization |

### 7. Browser

| # | Atomic claim | Check |
|---|---|---|
| 7.1 | All tree nodes are displayed | select.test.ts "selectTree > lists every node in hierarchy order with depth and child IDs"; "keeps retired branches and orphaned nodes"; MANUAL (done 2026-12-05): test/fixture-roles/UI-CHECK.md (10 fixture nodes) |
| 7.2 | Concurrent bets are displayed and selectable | select.test.ts "selectBets > returns all three concurrent bets …"; "filters active / closed"; MANUAL (done 2026-12-05): test/fixture-roles/UI-CHECK.md |
| 7.3 | The current observed ticket status shows before semantic reconciliation | select.test.ts "shows the latest observed ticket state even before it is acked"; test/e2e.test.ts "phase 07: complete loop through server + CLI > runs the whole loop" (ticket_state submitted and deduped before reconciliation) |
| 7.4 | Original evidence is shown | select.test.ts "exposes the stored review with resolved evidence"; "keeps superseded observations, marked, grouped by kind under their frozen run" |
| 7.5 | Copy-ready next-bet context is shown | select.test.ts "next-bet includes the latest nextBetContext"; MANUAL (done 2026-12-05): test/fixture-roles/UI-CHECK.md |
| 7.6 | A reload keeps the canonical state | shell.test.ts "restart restores state, receipts and pending reports"; "GET /state carries workspace, spool and instance; 304 only with the same instance, revision and spool"; MANUAL (done 2026-12-05): test/fixture-roles/UI-CHECK.md (restart on another workspace) |
| 7.7 | Copy buttons give the right roles and IDs | select.test.ts "renderStartPrompt > tree-manager seed: path, attach line, all five skills", "names the CLI by its absolute path and the workspace by --workspace (the workspace need not be the repo)" and the other renderStartPrompt tests; MANUAL (done 2026-12-05): test/fixture-roles/UI-CHECK.md |
| 7.8 | No fake data and no fake CTA | MANUAL (done 2026-12-05): test/fixture-roles/UI-CHECK.md (fixture page) and test/fixture-roles/gaps/gap-empty-ui.md (empty workspace: no invented content, every button works); no automated test |

## §8.1 Hill-climbing fixtures

These rows judge what a role does, so each one is primarily a run of a Claude subagent in `test/fixture-roles/`. Its output must parse against the contract and is then reviewed. Where a deterministic test covers the mechanical half, it is listed too.

| # | Fixture | Pass condition | Check |
|---|---|---|---|
| F1 | Seed rant with vague BEH/CAP | Keeps unknowns; a meaningful hierarchy; no invented semantics or business layers | test/fixture-roles.test.ts "the v2 batch and the final tree meet the §8.1 seed conditions"; "a dry-run reduce of the rerun batch on a state holding only its rant report meets the §8.1 seed conditions"; MANUAL (done): test/fixture-roles/REVIEW.md (v1 failed, skills fixed, v2 and the rerun pass); skills.test.ts "does not define BEH or CAP" |
| F2 | Node writing at mixed levels | Clear problem, rationale and criterion; candidate solution kept separate; right granularity | test/fixture-roles.test.ts "every batch file parses as ApplyRequest once the actor is added in memory" (seed batches: goal/subproblem/flow/system nodes); examples.test.ts "02-write-problem-node.md:… ProblemNode"; MANUAL: granularity review |
| F3 | Two sessions report the same discovery | The stable existing node is enriched; no duplicate branch | test/fixture-roles.test.ts "P1-READER is under P1, open, and cites the correction and both duplicate discovery reports"; examples.test.ts "03-reconcile-tree.md replays in order without rejection" (P1 is enriched, no new node) |
| F4 | User says the agent chose the wrong decomposition | Parent and meaning corrected without losing unrelated branches or historical evidence | test/fixture-roles.test.ts "P1-READER is under P1, …"; "no seed node changed stage"; core.test.ts "keeps root and identity stable across a move and a correction" |
| F5 | Done ticket, no user run | No human-outcome promotion | examples.test.ts "03: the Done ticket promotes nothing past prototyped, …"; core.test.ts "adopts an artifact by explicit entry id; … ticket status alone is not readiness"; test/fixture-roles.test.ts "the FIXTURE-301 Done ticket_state E-62624a83 is acked recorded and changed nothing" |
| F6 | Internal output check succeeds, parent fails | Independent output verdict; parent unchanged or updated as the evidence allows | role run (done): test/fixture-roles/gaps/gap-output-check.md; core.test.ts "never promotes a parent because children are green; technical verification goes through an internal output-check run"; examples.test.ts "04-verify-node.md replays in order without rejection"; core.test.ts "close / reopen / review are independent per bet …" |
| F7 | Overlapping concurrent bets | No overwrite or closure of an unrelated bet; correct artifact adoption | examples.test.ts "03: … other bets are untouched"; core.test.ts "allows an output bet with one artifact row, overlapping scopes, …"; test/fixture-roles.test.ts "B-CRIT exists beside B-QUEST and B-STORY, which are unchanged from the seed apart from reducer bookkeeping" |
| F8 | Results with unmeasured metrics and mixed feedback | Nulls, provenance and contradictions kept; every prepared question and the CTA captured | test/fixture-roles.test.ts "each of the 15 results observations exists as an observation entry tied to run E-1293c930"; MANUAL (done): REVIEW.md; core.test.ts "observations must use the run's frozen question/metric ids; …"; examples.test.ts "09-fill-results.md:… Report" |
| F9 | Review with an encouraging one-person result | Scope-limited advancement, actionable next-bet context, no premature verified root | test/fixture-roles.test.ts "B-SAT has an inconclusive review and is not closed"; examples.test.ts "10-review-bet.md:… Report"; core.test.ts "never promotes a parent because children are green; technical verification goes through an internal output-check run" |
| F10 | Tree diff after an unrelated edit | Changes bounded by sequence, with rationale and evidence; an accurate communication draft | select.test.ts "selectDiff > groups material changes by entity with reason and sources, ignoring bookkeeping"; "respects window bounds: fromSeq exclusive, toSeq inclusive"; select.test.ts selectBetDiff tests; UI-CHECK.md (diff rendered); communication draft: role run checked against selectDiff, test/fixture-roles/gaps/gap-narrate-check.md |

## §10 Phase definitions of done

| Phase | Definition of done (split) | Check |
|---|---|---|
| 01 | Parse the four entities | examples.test.ts "every block parses against src/core/types.ts" (ProblemNode, Bet, Deliverable and Entry through ApplyBatch/Report); "examples/seed-state.json > parses as State" |
| 01 | Parse typed reports | examples.test.ts "a <kind> report is shown" for all nine Report kinds, plus their parse tests |
| 01 | Parse observation provenance | examples.test.ts "09-fill-results.md:… Report"; "09-fill-results.md:… ApplyBatch" (observation entry with provenance) |
| 01 | Parse multiple bets | examples.test.ts "has concurrent outcome and output bets, …" |
| 01 | Skill skeletons exist | skills.test.ts "exactly ten skill folders exist and match the §8 table" |
| 02 | Atomic apply | core.test.ts "a rejected command leaves state unchanged (whole batch)"; "applies an outcome bet with its four rows atomically; …" |
| 02 | Evidence references | core.test.ts "change sources must exist; reason is required"; "results need a frozen run; reviews need persisted evidence" |
| 02 | Stable IDs | core.test.ts "keeps root and identity stable across a move and a correction"; "bet kind and root are immutable" |
| 02 | Cycle guards | core.test.ts "rejects a parent cycle …"; "rejects an explicit dependency cycle"; "… rejects a recursive support cycle" |
| 02 | Independent phases | core.test.ts "close / reopen / review are independent per bet and closing needs a review" |
| 02 | Frozen runs | core.test.ts "a frozen run stays byte-for-byte unchanged after later design edits"; "freezes actual artifact ids, and validates overrides" |
| 02 | Diff | select.test.ts "selectDiff > …" (three tests) |
| 02 | Idempotency | core.test.ts "duplicate request ids replay; …"; "ticket transition dedupe: …" |
| 03 | Two manually started sessions can read and report | shell.test.ts "submit, duplicate submit is not duplicated, pending and read"; "bindings > a second tree-manager needs --force; lookups by session and role"; BLOCKED ON USER: U2 for two real sessions |
| 03 | The manager can apply | shell.test.ts "stale expectedRevision returns 409 …" (a successful apply comes first); "apply needs the server" |
| 03 | A restart keeps state | shell.test.ts "restart restores state, receipts and pending reports" |
| 03 | Stale writes fail safely | shell.test.ts "stale expectedRevision returns 409 and leaves state unchanged; the queue keeps working" |
| 04 | Tree visible | select.test.ts "selectTree > …"; MANUAL (done 2026-12-05): test/fixture-roles/UI-CHECK.md |
| 04 | Multiple bets selectable | select.test.ts "selectBets > …"; MANUAL (done 2026-12-05): test/fixture-roles/UI-CHECK.md |
| 04 | Table, links, results and handoff render | select.test.ts "selectBetView > …" (seven tests); MANUAL (done 2026-12-05): test/fixture-roles/UI-CHECK.md |
| 04 | Polling works | shell.test.ts "GET /state carries workspace, spool and instance; 304 only with the same instance, revision and spool"; MANUAL (done 2026-12-05): test/fixture-roles/UI-CHECK.md |
| 04 | Copy prompts work | select.test.ts "renderStartPrompt > …"; MANUAL (done 2026-12-05): test/fixture-roles/UI-CHECK.md (clipboard path) |
| 05 | Ten short skills and three role definitions | skills.test.ts (all tests) |
| 05 | Run seed with an actual Claude subagent on fixtures; validate output | Done: test/fixture-roles/seed-rant, seed-rant-rerun; test/fixture-roles.test.ts "replaying the accepted v2 batch with reduce() on the state just before it gives the recorded final state" |
| 05 | Run shape the same way | Done: output bet B-CRIT (test/fixture-roles/sat-bets) and outcome bet B-CAP with its four rows (test/fixture-roles/outcome-bet; commit dry-run accepted, rejected without the cta row) |
| 05 | Run a correction the same way | Done: seed-rant v1 → v2 and the sat-bets decomposition correction E-90bf7c33; test/fixture-roles.test.ts "P1-READER is under P1, …" |
| 05 | Run review the same way | Done: sat-bets rv-results.json and rv-review.json; test/fixture-roles.test.ts "B-SAT has an inconclusive review and is not closed" |
| 05 | Refine examples from failures | Done: examples 01, 03, 04, 06, 09 and 10 and seven skills changed from the role runs (REVIEW.md); examples.test.ts keeps every added block parsing |
| 06 | Validate the plugin with the installed Claude types | `pnpm test:plugin` (scripts/test-plugin.sh typechecks hooks and tests against the installed Claude Code types, then validates and runs `claude plugin test`; both type layouts were exercised on 2026-12-05; with no types found it prints SKIPPED and only validates and tests); BLOCKED ON USER: U3 for runtime |
| 06 | Manually attach two sessions | BLOCKED ON USER: U2 |
| 06 | A verified Linear MCP status change persists a report and wakes the manager | plugin/tests/messenger.test.ts "a state change: next once, authoritative read, ticket_state submit with the contract dedupe key, manager woken"; BLOCKED ON USER: U1 for live |
| 06 | Fallback sync works | plugin/tests/messenger.test.ts "/org-sync replays the spool, reads linked tickets itself and records a changed state"; "/org-sync wakes the manager when an earlier wake was refused"; shell.test.ts "spools while the server is down; sync replays exactly once"; BLOCKED ON USER: U6 |
| 07 | Seed → concurrent bets → prototype and specification → ticket event → result → review → tree diff → next-bet context | test/e2e.test.ts "phase 07: complete loop through server + CLI > runs the whole loop" (five bound sessions through the server and CLI); examples.test.ts replay of example 03 covers the ticket-event-to-reconcile slice |
| 08 | Ask the user for a rant and opportunities | BLOCKED ON USER: U4 |
| 08 | Role subagents propose the initial tree and bet | the test/fixture-roles flow (seed-rant-rerun ran it on the user's demo rant); BLOCKED ON USER: U4 |
| 08 | The user approves; the single manager commits the actual data | BLOCKED ON USER: U4; MANUAL: confirm no fixture IDs or fictional results are in the real workspace |
| 08 | Persistent sessions are started by hand | BLOCKED ON USER: U2 |
| 09 | Deliver the actual writing-agent flow to a real peer | BLOCKED ON USER: U5 |
| 09 | Record genuine evidence | BLOCKED ON USER: U5 |
| 09 | Review, then advance or revise | BLOCKED ON USER: U5 |

Counts: §10.1 has 7 bullets split into 54 claims (2.8 records the reducer rule settled after review); §8.1 has 10 fixture rows; §10 has 9 phases split into 40 done-criteria.
