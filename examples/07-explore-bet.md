# Explore backward from the person and experience

## Initial bet table

B-SAT planVersion 1: target person unconfirmed, generic before/after demo, tentative rant/question/draft/review/eval flow, CTA “would you use this again?” The outcome claim is faithful writing with less effort. Flow technical details unresolved.

## Day / hour 1: work backward

- Rant: “I want them to feel that I understood what they meant. They shouldn't have to learn the eval system first. Can they bring their own idea instead of me presenting a prepared prompt?”
- Prototype A: show an example draft and ask a peer what is distinctive. Peer says it looks like a generic writing assistant. This is rehearsal feedback, not proof of user value.
- Prototype B: show the original messy rant, the corrected intent brief, the feedback and a revised draft. Peer correctly explains the intended improvement, but this still doesn't establish the actual benefit.
- Recruitment: contact a peer who has a real writing task now; don't wait until technical flow is polished.

## Plan patch proposal

| Row | Before | After |
|---|---|---|
| Person | generic peer | find peer with actual writing task and current AI workaround; confirm session |
| Communication | explain eval system | show original meaning → draft → user's correction → revised draft; let participant judge |
| Flow | draft then score | preserve a visible intent brief and accepted feedback; exact evaluator implementation still open |
| CTA | would you use it again? | bring actual idea, complete draft, invite another independent task; record actual follow-through |
| Evidence | “liked it” | baseline/task, fidelity rating, clarification burden, task completion and assistance, response to CTA |

Each prototype tried gets its own `prototype_review` report (`bin/org submit proto-b.json`); the manager turns it into an artifact entry plus an artifact review.

<!-- schema: Report -->
```json
{"kind":"prototype_review","label":"Demo narrative B","approach":"Show the messy rant, the corrected intent brief, the feedback and the revised draft.","refs":[{"label":"demo script","uri":"fixtures/demo-b.md","version":"v1"}],"observations":"Peer correctly explained the intended improvement; rehearsal only, no target-user evidence.","decision":"accept","nextChange":"Let the participant bring their own idea instead of a prepared prompt."}
```

The manager needs two batches because entry IDs are assigned on commit: first `entry.add` of the artifact (returning, say, `E-31`), then the review citing it, with the ack of the report (`E-30`).

<!-- schema: ApplyBatch -->
```json
{"expectedRevision":31,"requestId":"proto-review-E30","commands":[
  {"type":"entry.add","scope":{"rootId":"G1","betId":"B-SAT","deliverableId":"D-COMM"},
   "data":{"kind":"artifact_review","artifactId":"E-31","observations":"Peer correctly explained the intended improvement; rehearsal only, no target-user evidence.","decision":"accept","nextChange":"Let the participant bring their own idea instead of a prepared prompt."}},
  {"type":"ack","reportId":"E-30","disposition":"applied","summary":"Demo narrative B recorded as artifact E-31 with its review."}
]}
```

Then submit a `plan_patch` on `basePlanVersion: 1` with the changed rows as full deliverables (two of the four rows shown; unchanged rows are omitted) and actual artifact references. Manager updates canonical plan to version 2 if accepted. If another manager report already changed v1, read current version and reconcile rather than overwriting it. Send discoveries affecting P1/P2/P3 to the tree manager.

<!-- schema: Report -->
```json
{
  "kind": "plan_patch",
  "basePlanVersion": 1,
  "reason": "Working backward: real participant with a current workaround; CTA observes follow-through, not stated intent.",
  "refs": [{"label":"demo script","uri":"fixtures/demo-b.md","version":"v1"}],
  "patch": {"nextAction": "Confirm a peer with an actual writing task; rehearse demo B."},
  "deliverables": [
    {"id":"D-PERSON","betId":"B-SAT",
     "spec":{"kind":"person","audience":"Peer with an actual writing task and a current AI workaround","candidate":"","outreach":"Ask a peer to bring a real idea they need to write up now; confirm a session.","sessionTime":null},
     "acceptance":["Participant and actual writing task confirmed."],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]},
    {"id":"D-CTA","betId":"B-SAT",
     "spec":{"kind":"cta","ask":"Bring an actual idea, complete a draft, then try another independent task.","behaviorToObserve":"Whether they actually start a second task, recorded separately from saying yes."},
     "acceptance":["Neutral task instructions and exact ask prepared."],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]}
  ]
}
```

## When to create an output bet

Comparing high-value questioning to fixed questioning is a real uncertainty: create B-QUEST. Rewording one label after the direction is settled is an ordinary artifact revision, not a separate bet. Both should be traceable but don't inflate the system.

## Daily slide draft

1. This bet: faithful writing with less effort.
2. Yesterday: rough demo did not distinguish us; peer understood revised demo narrative.
3. Open: which questions change the output; actual user burden unmeasured.
4. Blocker: participant not yet confirmed.
5. Today's proposed commitments: confirm a tester, finish minimal feedback loop, rehearse test. User confirms commitments and uses their external slideshow/Linear.
