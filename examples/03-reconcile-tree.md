# Reconcile two agents and a human correction

## Starting state

The fixture [seed-state.json](seed-state.json) at revision 0: G1 root; P1 clarification, F1 intent brief under P1; P3 reusable criteria, S1 criteria persistence under P3; P4 applying feedback. All framed except C1 open. Bet B-SAT (outcome) and B-QUEST (output) are concurrently active. The flow session works on ticket FIXTURE-101 for D-FLOW; no report below gives its URL or title, so the manager does not link it yet. Ticket IDs are fake; no real Linear mutations. The labeled JSON blocks below replay in order on the fixture (`test/examples.test.ts`).

## Incoming report E-21 — verified status

The mod submitted this from the flow session after a Linear MCP `save_issue` status change, with dedupe key `FIXTURE-101:started:done:2026-12-05T10:20:00-08:00`.

<!-- schema: Report; as: execution:B-SAT:D-FLOW; id: E-21 -->
```json
{"kind":"ticket_state","before":{"id":"FIXTURE-101","stateId":"started","name":"In Progress","type":"started","updatedAt":"2026-12-05T10:00:00-08:00"},"after":{"id":"FIXTURE-101","stateId":"done","name":"Done","type":"completed","updatedAt":"2026-12-05T10:20:00-08:00"}}
```

Dashboard immediately shows the observed Done state; no node changes stage. Manager records/acks this report and awaits work context.

## Incoming report E-22 — flow execution session

<!-- schema: Report; as: execution:B-SAT:D-FLOW; id: E-22 -->
```json
{"kind":"work","ticketIds":["FIXTURE-101"],"accomplished":"Built first intent-brief prototype; one-question and three-question variants.","artifacts":[{"label":"prototype","uri":"fixtures/intent-brief-v1.md","version":"v1"}],"checks":["Two internal fixture rants returned editable briefs; no user test yet."],"discoveries":["Question selection changes the resulting draft more than question count alone."],"blockers":["No evidence of actual user effort."],"suggestedNext":"Compare question strategies on real rants."}
```

## Incoming report E-23 — bet manager after exploration

<!-- schema: Report; as: bet-manager:B-SAT; id: E-23 -->
```json
{"kind":"context","text":"Peer rehearsal suggested our questions are too generic. I want the comparison to test whether high-value questions change the draft, not merely fewer questions. We still need a target participant. The next flow spec should preserve the brief and draft for review.","refs":[]}
```

## Good reconciliation

- Enrich P1.context with both reports and the unresolved user-effort claim; revise candidateSolution from “fewer questions” to “ask questions whose answer affects the draft.” Preserve P1's ID and goal.
- Enrich F1.context with the actual v1 prototype and internal checks; create artifact Entry E-24 and cite it in F1. Set F1 prototyped, not verified; checks did not establish human confirmation.
- Do **not** create a duplicate “ask better questions” subproblem when P1 already contains that uncertainty. Keep S1/P3/P4 unchanged.
- Preserve B-SAT and B-QUEST as independent bets. If the latter's hypothesis changes materially, update its planVersion and keep previous run snapshots; do not overwrite the outcome protocol.
- Record D-FLOW's adopted artifact and sharpen its one-liner, but keep it `exploring`: it moves to `implementing` only when its Linear project is specified and its tickets are made, and never to `ready` without actual evidence for its acceptance criteria. Adopting E-24 is a material design change, so the reducer bumps B-SAT's planVersion. Surface missing participant as a blocker.
- Take ticket refs only from a report's fields. E-21 and E-22 give FIXTURE-101's ID but no URL or title, so leave D-FLOW's tickets empty and ack E-22 `needs_followup`; never invent a URL or title.
- Apply with source IDs E-22/E-23 and generated before/after changes; ack each report. E-21 is acked as `recorded`. No claim of customer evidence.

Before Batch A the manager confirms that E-22's artifact file `fixtures/intent-brief-v1.md` exists in the workspace (a premise of this fictional fixture). If it cannot be confirmed, add no artifact entry, keep F1 framed and ack E-22 `needs_followup`.

Batch A records the confirmed artifact and enriches P1; the server returns the new artifact's entry ID (fixture `E-24`).

<!-- schema: ApplyBatch; as: tree-manager; ids: E-24 -->
```json
{
  "expectedRevision": 3,
  "requestId": "reconcile-E21-E23",
  "commands": [
    {"type":"entry.add","scope":{"rootId":"G1","betId":"B-SAT","deliverableId":"D-FLOW"},
     "data":{"kind":"artifact","label":"Intent-brief prototype","approach":"One-question and three-question variants","refs":[{"label":"prototype","uri":"fixtures/intent-brief-v1.md","version":"v1"}]}},
    {"type":"node.put","reason":"Reports E-22/E-23: question selection matters more than count; user effort unmeasured.","sourceIds":["E-22","E-23"],
     "value":{"id":"P1","parentId":"G1","kind":"subproblem","title":"Clarify intent with low effort",
      "problem":"Raw thinking omits consequential intent; excessive questioning can become a burden.",
      "rationale":"Faithful writing depends on recovering intent without exhausting the writer.",
      "context":"Natural rants and conversation. Internal v1 checks: question selection changes the draft more than question count (E-22); peer rehearsal found the questions too generic (E-23). Actual user effort is unmeasured.",
      "candidateSolution":"Ask questions whose answer affects the draft.","dependsOnIds":[],
      "criterion":"Representative users confirm intent is captured and can proceed without burdensome clarification.",
      "verificationScope":"Initial pilot; refine criterion in a bet.","stage":"framed","evidenceIds":[]}},
    {"type":"ack","reportId":"E-21","disposition":"recorded","summary":"FIXTURE-101 observed Done; workflow state only, no stage change."},
    {"type":"ack","reportId":"E-23","disposition":"applied","summary":"P1 candidate solution and context updated; missing participant remains a blocker."}
  ]
}
```

Batch B cites `E-24`, moves F1 to prototyped, and adopts the artifact in D-FLOW without marking it ready or linking the ticket.

<!-- schema: ApplyBatch; as: tree-manager -->
```json
{
  "expectedRevision": 4,
  "requestId": "reconcile-E22",
  "commands": [
    {"type":"node.put","reason":"Internal artifact v1 exists (E-24); no human confirmation yet.","sourceIds":["E-22","E-24"],
     "value":{"id":"F1","parentId":"P1","kind":"flow","title":"Turn rant into a usable intent brief",
      "problem":"A user needs to inspect and correct meaning before drafting.",
      "rationale":"An explicit brief helps downstream drafting.",
      "context":"Prototype v1 (E-24) returned editable briefs for two internal fixture rants; no user test yet.",
      "candidateSolution":"Rant → selected questions → editable intent brief.","dependsOnIds":[],
      "criterion":"Given a real rant, participant confirms/corrects the brief and continues.",
      "verificationScope":"Initial pilot; refine criterion in a bet.","stage":"prototyped","evidenceIds":["E-24"]}},
    {"type":"deliverable.put","reason":"Adopt prototype v1; acceptance not yet evidenced. FIXTURE-101 stays unlinked until a report gives its URL and title.","sourceIds":["E-22","E-24"],
     "value":{"id":"D-FLOW","betId":"B-SAT",
      "spec":{"kind":"flow","steps":["Rant","Questions","Writing","Review","Eval","Improved writing"],
       "solutions":[{"nodeId":"F1","approach":"Explore a correctable intent brief."},{"nodeId":"F2","approach":"Expose draft and feedback-driven revision."},{"nodeId":"S1","approach":"Explore preserving accepted criteria; BEH/CAP undefined."}]},
      "acceptance":["Representative task can complete; draft and revision visible."],
      "status":"exploring","tickets":[],
      "selectedArtifactIds":["E-24"],"readyEvidenceIds":[]}},
    {"type":"ack","reportId":"E-22","disposition":"needs_followup","summary":"Applied: F1 prototyped on E-24; D-FLOW keeps exploring (no Linear project yet); blocker: no participant. Missing: FIXTURE-101's URL and title, so the ticket is not linked."}
  ]
}
```

## Direct user correction (E-25)

The tree manager first preserves the correction as a report in its own session.

<!-- schema: Report; as: tree-manager; id: E-25 -->
```json
{"kind":"context","text":"User correction: the clarification flow is a shared capability, not one isolated feature. The parent is about creating writing faithful to intent. The eval system is not just scoring; BEH/CAP will be explained later and stay unknown. Keep the bigger vision.","refs":[]}
```

“No, I see the clarification flow as a shared capability, not one isolated feature. The point of the parent is how to create writing faithful to intent. Also the eval system is not just scoring — I’ll explain BEH/CAP later. Keep that unknown. Don't lose the bigger vision.”

Good manager response: restate distinction, move F1 only if user confirms the structural intent (e.g. keep it under P1 and add explicit prerequisites from F2/P4, rather than duplicate it), update P2/P3 context, and change C1 candidate solution to unspecified pending the user's explanation. Preserve stable IDs and previously recorded prototype evidence. Do not replace P3 with an imagined reinforcement-learning system.

## Example diff

```
~ P1.candidateSolution: fewer questions → consequential questions
~ F1.stage: framed → prototyped (E-24; internal artifact only)
~ P4.dependsOnIds: [P3] → [P3, F1] (user correction E-25; only if confirmed; F2 already depends on F1)
~ C1.context: scoring-only assumption → mechanism unresolved (E-25)
= G1/P3/S1/P4: unchanged stage
```

Negative examples: turn a Done ticket into verified goal; overwrite a teammate's report; delete an old subtree and create new IDs; report that customer effort improved based on fixture tests; merge two active bets merely because they overlap.
