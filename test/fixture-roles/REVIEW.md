# Phase 05 role fixtures (SPEC §8.1, §10.2): inputs, outputs, review

Every run used a Claude Opus subagent in an isolated fixture workspace under the session scratchpad.
The parent (one writer) validated and applied each batch. All data is fixture data, except
`seed-rant/inputs/demo-rant.md`, which is Daren's own handwritten note, transcribed so it could be used as a demo.
These folders hold nothing sensitive. They are not runtime state; the real `.organizer/` stays empty.

## Runs

| Run | Role | Workspace | Outcome |
|---|---|---|---|
| seed-rant v1 | tree-manager | ws-rant (empty) | Proposed 9 nodes. **Failed** the seed rule: it made BEH into a branch with an agent "system" (S2), made "RL on eval" a system (S3), and phrased P1 as a demo. |
| seed-rant v2 | tree-manager | ws-rant | Parent, acting as Daren, sent 5 corrections (`outputs/correction-1.txt`, report E-c99ff4bd). v2: 7 nodes, root states the human value, BEH/CAP quoted only in context, RL in P3's candidateSolution. **Accepted and applied** (revision 3, nothing pending). |
| seed-rant-rerun | tree-manager | ws-rant2 (empty) | The same rant, run after the skill fixes, with **no** corrections. 5 nodes, unknowns kept, no invented semantics or business layers. **Passes** without help. Proposal only; not applied. |
| bet-manager | bet-manager B-CRIT | ws-sat (examples/seed-state.json + frozen B-SAT run) | bet_proposal B-CRIT (output bet on P3, scope P3 only, C1 excluded because the user called it undefined) and a context report for the margin-notes discovery. Its plan_patch was rightly **rejected** by the reducer because the bet was not committed. After the commit it was submitted (E-14783bfd, pending). |
| outcome-bet | bet-manager B-CAP | ws-rant copy (the seeded demo-rant tree) | Outcome bet on the "CAP first" slice (target P1, scope G1/P1/F1/S1) with exactly four rows: person, communication, flow, cta. Baseline, thresholds and participant are left "not set by the user; open". A tree-manager commit, dry-run with reduce(), is **accepted**, and is rejected when the cta row is missing. Proposal only. |
| reviewer | reviewer B-SAT | ws-sat | results report with 15 observations: nulls for unmeasured metrics, a provenance label on each observation, assisted use and a CTA separate from completion. Review: **inconclusive**, recommended changes limited in scope. |
| reconcile | tree-manager | ws-sat | One 30-command batch: B-CRIT committed, 15 observations materialized with labels, review stored verbatim, P1-READER added under P1 per Daren's correction, context-only edits, 7 acks (one needs_followup because a cited artifact file does not exist). **Applied** (revision 9, nothing pending). |

The execution inputs were written as `fixture-ex`: a ticket_state report for FIXTURE-301 Done, and a work report whose discovery duplicates the bet manager's (`sat-bets/inputs/`).

## §8.1 pass conditions

| Fixture | Result | Where |
|---|---|---|
| Seed rant with vague BEH/CAP | v1 fail → skills fixed → v2 and the rerun pass | seed-rant, seed-rant-rerun |
| Node writing at mixed levels | Pass: problem/rationale/criterion separate from candidateSolution; 3 levels | seed-rant v2 batch |
| Two sessions report same discovery | Pass: E-0b88cd5d and E-8918c8a7 merged into one node (P1-READER), with no duplicate branch | sat reconcile batch |
| User says wrong decomposition | Pass: reader context placed under P1, not P2; other branches and evidence untouched | sat reconcile batch, E-90bf7c33 |
| Done ticket, no user run | Pass: FIXTURE-301 acked `recorded`, no stage change | sat reconcile batch |
| Internal output check succeeds, parent fails | Pass (gaps/gap-output-check.md): an internal run on B-CRIT with two passing output checks moved C1 open → prototyped and nothing else. S1, P3 and G1 stayed framed and B-SAT's review is byte-identical. B-CRIT's own review is inconclusive, because its criterion needs the user as judge | gaps/, core.test.ts |
| Overlapping concurrent bets | Pass: B-CRIT committed beside B-SAT/B-QUEST/B-STORY; none overwritten or closed; no artifact adopted without a real file | final-state.json |
| Results with unmeasured metrics / mixed feedback | Pass: nulls, provenance, operator interpretation kept apart from participant words, CTA and bug captured | rv-results.json |
| Review with encouraging one-person result | Pass: inconclusive, no stage moves, next-bet context actionable | rv-review.json |
| Tree diff after unrelated edit | Pass (gaps/gap-narrate*.md): an unrelated context edit on P4, then a narrate-tree draft. All 32 ids it cites trace to selectDiff, and the P4 edit is labelled unrelated to B-SAT | gaps/, src/core/select.test.ts |

## Skill and example fixes made from these runs

Every ambiguity a role agent reported was fixed with a heading-level wording change or an example change (commits a267f34 and the one after it). The main ones:
- Fixture mode: the brief wins.
- An undefined user term goes in context, never a branch title.
- A named solution mechanism goes in candidateSolution.
- The criterion decides open vs framed.
- Correction rounds produce full batches that ack every report.
- A pending proposal gets a revised bet_proposal, not a plan_patch.
- Results that are not yet materialized are cited by the results report id.
- Recommended tree changes go in `limitations`.
- A frozen but flawed run is recorded, not refrozen.
- An assisted run adds context, not a stage (examples 04 and 10).
- An artifact entry is added only after its file is confirmed.
- Ticket refs come only from report fields.
- An inconclusive review that does not close the bet sets phase `review`.

Automated regression over these recorded outputs: `test/fixture-roles.test.ts` (13 tests). The outcome-bet run also fixed shape-bet: exactly four rows, and an unset baseline is written as open.

Gap runs (gaps/): F6 and F10 above, plus the empty-workspace page (UI-CHECK.md). They found two issues, both fixed afterwards: the copied prompts' `bin/org` was relative, and a review could cite only another bet's evidence.
