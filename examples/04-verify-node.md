# Verification stages are scoped claims

The following evidence is fictional and illustrates different standards.

| Event | Defensible update | Not justified |
|---|---|---|
| Ticket FIXTURE-101 Done | UI displays completed ticket; record progress | F1 or G1 verified |
| v1 prototype generates editable briefs for two fixtures | F1 prototyped | Real users need less effort |
| Internal tests establish S1 retrieves the accepted criterion in all defined fixtures, recorded as an internal run with `output_check` observations | S1 supported or verified **only** against a predeclared technical criterion matching those fixtures, citing those observation IDs | P3's real-world usefulness or G1 verified |
| Peer says “looks cool” in rehearsal | Communication received reaction; preserve quote as reported | Target user completed a task |
| P01 confirms meaning of a real draft, but required many interventions | P2 stays at its current stage (framed or prototyped) and records the assisted result in context; P1 effort criterion remains open/prototyped | P2 supported, G1 verified or lower effort |
| P02 actually repeats the task without help and recorded baseline/task metrics meet criterion | Supports G1 for those tested participants and tasks; manager determines whether scoped criterion is met | All writers or long-term retention |

An assisted run is not independent use, so it adds context, not a stage; one run can make P2 supported only if it was unassisted and P2's verificationScope is narrowed to that participant and task.

Evidence for a stage must be an artifact, artifact review, run, observation or a results/review/prototype_review report from the same root. Ticket-state, work, context and plan reports are progress, so the reducer rejects them as the only evidence.

## Internal check as evidence (replayed on seed-state.json)

A technical check becomes evidence through an internal run of the output bet that owns it. The tree manager freezes B-QUEST's current plan (run fixture `RUN-Q1`), then records the check as an `output_check` observation (fixture `E-41`), then cites it.

<!-- schema: ApplyBatch; as: tree-manager; ids: RUN-Q1 -->
```json
{"expectedRevision":0,"requestId":"freeze-B-QUEST-internal","commands":[
  {"type":"run.freeze","betId":"B-QUEST","expectedPlanVersion":1,"mode":"internal","participant":"internal fixture rants","context":"Two fixture rants through the v1 question variants; no person involved."}
]}
```

<!-- schema: ApplyBatch; as: tree-manager; ids: E-41 -->
```json
{"expectedRevision":1,"requestId":"check-RUN-Q1","commands":[
  {"type":"entry.add","scope":{"rootId":"G1","betId":"B-QUEST"},
   "data":{"kind":"observation","runId":"RUN-Q1","value":{"kind":"output_check","text":"Both fixture rants produced an editable intent brief.","passed":true},"provenance":"self_review","sourceExcerpt":"Two internal fixture rants returned editable briefs; no user test yet.","refs":[]}}
]}
```

<!-- schema: ApplyBatch; as: tree-manager -->
```json
{"expectedRevision":2,"requestId":"F1-prototyped","commands":[
  {"type":"node.put","reason":"Internal check E-41 shows a working brief prototype; no human confirmation.","sourceIds":["E-41"],
   "value":{"id":"F1","parentId":"P1","kind":"flow","title":"Turn rant into a usable intent brief",
    "problem":"A user needs to inspect and correct meaning before drafting.","rationale":"An explicit brief helps downstream drafting.",
    "context":"Internal run RUN-Q1: v1 produced editable briefs for two fixture rants (E-41); no user test yet.",
    "candidateSolution":"Rant → selected questions → editable intent brief.","dependsOnIds":[],
    "criterion":"Given a real rant, participant confirms/corrects the brief and continues.",
    "verificationScope":"Initial pilot; refine criterion in a bet.","stage":"prototyped","evidenceIds":["E-41"]}}
]}
```

Citing the E-21 ticket_state report alone for this change would be rejected.

## Example node patch proposal

Before: F1.stage = `framed`, criterion = “user confirms brief captures intended meaning and can continue.”

After: F1.stage = `prototyped`, context notes actual artifact v1 and internal fixture checks, evidenceIds includes E-24. Rationale: internal artifact exists; no human confirmation yet. Do not change criterion to “API returns a string” merely to mark the node green.

Later: P02 struggled because questions repeated information already in the rant. Add contradictory observation ID to P1, revise candidate approach or narrow confidence. If P1 had previously been verified for a specific sample, preserve that history and explicitly reopen/narrow scope when new evidence challenges it. A failed question strategy is not proof that clarification is unnecessary.

## What was implemented, after a review

When the review arrives, the tree manager reads the bet's work reports and ticket states for what was built. It writes that into the node's `context` or `candidateSolution` and lists those reports in the change's `sourceIds`; the stage moves only on the run's observations. If the verdict is rejected, the problem keeps its stage and the failed candidate is recorded, because a failed solution does not invalidate the problem.
