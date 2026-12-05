# Tree diff since B-SAT started (gap fixture, FICTIONAL data)

Tree manager, skill `narrate-tree` (Diff + Next opportunity). Workspace copy:
`/tmp/claude-1000/s/604217136707/scratchpad/roles/gap/ws-a` at revision 12.
Window: root G1, B-SAT `startSeq` 0, so `fromSeq` 0 (entries with seq > 0), up to the newest entry (seq 42). B-SAT is
in phase `review`, not closed, so the window has no upper bound. Every line cites the change entry (C-) or result
entry (R-) it comes from; ids are entry ids from `bin/org read`.

## What we believed

The frozen plan of run E-1293c930 (R): "A workflow that learns reusable communication criteria from feedback improves
on a generic writing assistant", with the claim that people "produce writing that faithfully communicates their intent
with less effort". Target G1, scope G1, P1, F1, P2, F2, P3, S1, P4. Success criterion was provisional, and the effort
measure was to be defined before freezing.

## What we tried

One external run, E-1293c930 (R), participant P01 (fictional): a peer with a real community-event idea; the operator
guided the review step. Only the prototype arm ran (E-6e5defd9, R). The snapshot records no artifact ids, so the
prototype version is unknown (E-36ff8bd3, R, self-review).

## What we learned (results, with provenance)

- Observed: the participant typed all content, answered four clarification turns, corrected the first draft and got
  a revised draft; the operator guided the review and clicked the review button twice, so this was assisted use, not
  independent completion; `taskSuccess` is null (E-6e5defd9; assistance also E-2a465f4c, reported).
- Participant said: the revised version "felt much closer to what they meant" (E-f42737e7, Q1) and rated it 4 of 5
  (E-90b7e876, M3). The generic assistant's draft was not rated, so there is no fidelity baseline.
- Effort is untested: time was not measured for either arm (E-01e07800, M1 null); four clarification turns were
  counted with no baseline count (E-63b9a160, M2 = 4).
- Unanswered: which question felt unnecessary (E-a212ff0a, Q2 null) and what would prevent using it again
  (E-9a9ac986, Q3 null).
- CTA: the participant said yes to trying another writing task but has not tried it (E-bc708df7, accepted, not
  completed).
- Bug: the revision button froze once; it recovered on refresh; reproduction unknown (E-bf8b3c31).
- Participant asked whether they could reuse their feedback on another piece: a question, not observed reuse
  (E-4664ecc6).
- Operator readings, not participant evidence: the first draft "missed the audience" (E-9e38df4c); question selection
  could be improved (E-cf93cf63); the usual baseline is pasting into a generic chat assistant, but no baseline arm ran
  (E-85e8194d).
- Run deviations (self-review): effort measure undefined at freeze; whether the baseline was confirmed before the run
  is unknown; the recorded run date is later than the results submission (E-36ff8bd3).

## What changed in the tree, and why

B-SAT's own record:
- B-SAT phase explore -> review, and its review is now stored: verdict **inconclusive**. It is a signal that
  draft-review-revise can recover intended meaning (P2/F2), it does not test the hypothesis (no baseline, effort
  unmeasured), and it says nothing about reusable criteria (P3/S1/P4). Sources: review report E-4f160b4d, results
  report E-936d444a, run E-1293c930 and observations E-6e5defd9, E-63b9a160, E-90b7e876, E-f42737e7 (C: E-2163e0fc,
  seq 33).

Nodes changed from B-SAT's results (context only; no stage moved, no evidence ids added, every node is still at the
stage it had):
- P1: clarification burden is unresolved (4 turns; the operator thinks a couple were redundant, the participant was
  not asked); reader context is split out to child P1-READER (C: E-f4eb442f, seq 35; sources E-90bf7c33, E-936d444a,
  E-63b9a160, E-a212ff0a).
- P2: "No user feedback yet" replaced with the run's feedback (felt much closer, 4/5, no baseline); not enough to move
  the stage (C: E-940a2f8a, seq 36; sources E-936d444a, E-90bf7c33, E-f42737e7, E-90b7e876).
- F2: what the assisted run showed about draft-review-revise, including the frozen revision button; the user's
  correction rules out supported/verified from one assisted run (C: E-3269c596, seq 38; sources E-936d444a,
  E-90bf7c33, E-6e5defd9, E-bf8b3c31).

Changes from a user correction and progress reports, not from B-SAT's run results (P1-READER and F1 cite B-SAT's
execution work report E-8918c8a7, which is progress, not evidence; B-CRIT is a separate bet):
- New node P1-READER under P1, stage open: "Capture who the reader is and what they already know". Source is the
  user's correction that missing reader context is an intent problem under P1, not a P2 drafting problem; it
  dedupes the same discovery from a bet-manager context report and an execution work report into one node
  (C: E-67d24a01, seq 34; sources E-90bf7c33, E-0b88cd5d, E-8918c8a7). Its criterion is a draft in the tree
  manager's wording, not yet agreed with the user.
- F1: a work report says an intent-brief prototype v1 was built and tried on two internal fixture rants; its file is
  not present, so no artifact was recorded and the stage stays framed (C: E-fb970489, seq 37; sources E-8918c8a7,
  E-90bf7c33). This is progress, not evidence.
- New output bet B-CRIT, "Turn one round of feedback into accepted, reusable criteria", target P3, phase explore,
  supporting B-SAT's flow deliverable D-FLOW, with its artifact deliverable D-CRIT (criteria sheet from one draft's
  margin notes, compared against the user's own notes on a second draft), status exploring. No evidence yet
  (C: E-06327e3d, seq 31 and E-6f042bcf, seq 32; source bet proposal E-4f9d683e). This is a new support bet, not a
  B-SAT result.

**Unrelated edit (not about B-SAT):**
- P4 context gained the user's remark that criteria transfer should first be tried by hand on the user's own next
  piece of writing before any automatic mechanism, and that whether this would count as improvement is undecided
  (C: E-5b0727cb, seq 42; source context report E-86a0b27c only). P4 is listed in B-SAT's scope, but this edit cites
  no B-SAT run, observation, results or review; it is not a B-SAT result and no stage moved (P4 stays framed).

Unchanged within the window: G1, P3, S1 and C1 have no change entries; no node was promoted.

## What we still need to test

- Whether the prototype preserves intent at least as well as the participant's usual generic chat assistant: needs a
  baseline arm, rated (E-90b7e876, E-85e8194d).
- "Less effort": needs a predeclared effort measure and timing in both arms (E-01e07800, E-36ff8bd3).
- Unassisted use (E-6e5defd9, E-2a465f4c); Q2 and Q3 (E-a212ff0a, E-9a9ac986); whether the second task actually
  happens (E-bc708df7); the revision-button freeze (E-bf8b3c31).
- Reusable criteria (P3/S1/P4) are untested by B-SAT (review in E-2163e0fc); B-CRIT targets P3 but has no results
  yet (E-06327e3d).

## Next opportunity (candidate only; not created or scheduled)

The reviewer's stored next-bet context (in E-2163e0fc) suggests iterating B-SAT as a new plan version narrowed to
P1/F1 and P2/F2, with comparable tasks in both arms, effort predeclared (minutes and clarification turns), both
drafts rated, prototype version recorded at freeze, and Q2/Q3 asked explicitly. Whether to iterate or close B-SAT,
and participant availability, are the user's choice; no bet, session or ticket is created by this draft.

## 60-second version

One problem: faithful writing with less effort (G1). One learning: an assisted participant recognized their intent in
a revised draft (E-f42737e7, E-90b7e876). One uncertainty: no baseline and no effort measure, so the claim is untested
(E-01e07800, review in E-2163e0fc, inconclusive). One candidate next step: a narrowed B-SAT iteration with a baseline
arm (not booked). Separately, P4 got an unrelated context note (E-5b0727cb).
