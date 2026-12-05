# Reconcile two agents and a human correction

## Starting state

G1 root; P1 clarification, F1 intent brief under P1; P3 reusable criteria, S1 criteria persistence under P3; P4 applying feedback. All framed except C1 open. Bet B-SAT (outcome) and B-QUEST (output) are concurrently active. D-FLOW links ticket FIXTURE-101; D-COMM links FIXTURE-102. Ticket IDs below are fake; no real Linear mutations.

## Incoming report E-21 — verified status

```json
{"kind":"ticket_state","before":{"id":"FIXTURE-101","stateId":"started","name":"In Progress","type":"started","updatedAt":"2026-12-05T10:00:00-08:00"},"after":{"id":"FIXTURE-101","stateId":"done","name":"Done","type":"completed","updatedAt":"2026-12-05T10:20:00-08:00"}}
```

Dashboard immediately shows the observed Done state; no node changes stage. Manager records/acks this report and awaits work context.

## Incoming report E-22 — flow execution session

```json
{"kind":"work","ticketIds":["FIXTURE-101"],"accomplished":"Built first intent-brief prototype; one-question and three-question variants.","artifacts":[{"label":"prototype","uri":"fixtures/intent-brief-v1.md","version":"v1"}],"checks":["Two internal fixture rants returned editable briefs; no user test yet."],"discoveries":["Question selection changes the resulting draft more than question count alone."],"blockers":["No evidence of actual user effort."],"suggestedNext":"Compare question strategies on real rants."}
```

## Incoming report E-23 — bet manager after exploration

“Peer rehearsal suggested our questions are too generic. I want the comparison to test whether high-value questions change the draft, not merely fewer questions. We still need a target participant. The next flow spec should preserve the brief and draft for review.”

## Good reconciliation

- Enrich P1.context with both reports and the unresolved user-effort claim; revise candidateSolution from “fewer questions” to “ask questions whose answer affects the draft.” Preserve P1's ID and goal.
- Enrich F1.context with the actual v1 prototype and internal checks; create artifact Entry E-24 and cite it in F1. Set F1 prototyped, not verified; checks did not establish human confirmation.
- Do **not** create a duplicate “ask better questions” subproblem when P1 already contains that uncertainty. Keep S1/P3/P4 unchanged.
- Preserve B-SAT and B-QUEST as independent bets. If the latter's hypothesis changes materially, update its planVersion and keep previous run snapshots; do not overwrite the outcome protocol.
- Record D-FLOW's ticket link and artifact, but readiness stays specified unless its acceptance criteria have actual evidence. Surface missing participant as a blocker.
- Apply with source IDs E-22/E-23 and generated before/after changes; ack each report. E-21 already recorded. No claim of customer evidence.

## Direct user correction (E-25)

“No, I see the clarification flow as a shared capability, not one isolated feature. The point of the parent is how to create writing faithful to intent. Also the eval system is not just scoring — I’ll explain BEH/CAP later. Keep that unknown. Don't lose the bigger vision.”

Good manager response: restate distinction, move F1 only if user confirms the structural intent (e.g. keep it under P1 and add explicit prerequisites from F2/P4, rather than duplicate it), update P2/P3 context, and change C1 candidate solution to unspecified pending the user's explanation. Preserve stable IDs and previously recorded prototype evidence. Do not replace P3 with an imagined reinforcement-learning system.

## Example diff

```
~ P1.candidateSolution: fewer questions → consequential questions
~ F1.stage: framed → prototyped (E-24; internal artifact only)
~ F2.dependsOnIds: [] → [F1] (user correction E-25; only if confirmed)
~ C1.context: scoring-only assumption → mechanism unresolved (E-25)
= G1/P3/S1/P4: unchanged stage
```

Negative examples: turn a Done ticket into verified goal; overwrite a teammate's report; delete an old subtree and create new IDs; report that customer effort improved based on fixture tests; merge two active bets merely because they overlap.
