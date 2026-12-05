# Shape a bet and concurrent output bets

## Input rant

“I have a hackathon Saturday. I want to show someone who struggles to get ideas out of their head that my agent can produce writing closer to what they actually mean. I could show a before and after, but I don't know how many questions to ask or whether evals will feel useful. I want to start prototyping now while someone else gives me feedback on the story. We should ask a real peer to bring an actual rant.”

## First proposal: one-liners only

The first thing the bet manager submits is vague on purpose. The user picked node P1 on the page and ranted about helping a peer get an idea out; the bet manager agrees the id B-RANT (no committed or proposed bet uses it), the user types `/org-attach bet-manager B-RANT`, and the proposal carries a one-line hypothesis and one one-liner `title` per row: what the experiment needs from it. Spec fields, acceptance and the protocol stay empty; exploration (07) fills them. `bin/org submit b-rant.json` refuses only what the tree manager could never commit (a missing row kind, an unknown node, a row id another bet owns), never missing detail.

<!-- schema: Report; as: bet-manager:B-RANT; id: E-50 -->
```json
{"kind":"bet_proposal","reason":"User rant in pane 2: show a peer that the agent writes what they mean; how is open.",
 "bet":{"id":"B-RANT","kind":"outcome","rootId":"G1","targetNodeId":"P1","scopeNodeIds":["P1","F1"],
  "title":"A peer gets their idea out","hypothesis":"Starting from a rant gets a peer closer to what they mean than their usual assistant.",
  "outcome":"A peer recognises the draft as what they meant.",
  "protocol":{"task":"","baseline":"","successCriterion":"","questions":[],"metrics":[]},
  "dueAt":null,"phase":"explore","planVersion":1,"startSeq":0,"nextAction":"Explore what each row needs before Saturday.","review":null},
 "deliverables":[
  {"id":"D-RANT-P","betId":"B-RANT","title":"A peer with a real idea to write up","spec":{"kind":"person","audience":"","candidate":"","outreach":"","sessionTime":null},"acceptance":[],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]},
  {"id":"D-RANT-C","betId":"B-RANT","title":"A way to show what changes for them","spec":{"kind":"communication","understand":"","feel":"","story":"","format":""},"acceptance":[],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]},
  {"id":"D-RANT-F","betId":"B-RANT","title":"A rant-to-draft flow they can use","spec":{"kind":"flow","steps":[],"solutions":[]},"acceptance":[],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]},
  {"id":"D-RANT-A","betId":"B-RANT","title":"An ask that shows whether they would come back","spec":{"kind":"cta","ask":"","behaviorToObserve":""},"acceptance":[],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]}
 ]}
```

Until it is committed the page lists B-RANT under "Proposed" with its hypothesis and the four one-liners. To revise it, submit another `bet_proposal` with the same id (never a `plan_patch`, which the reducer refuses for a pending bet). The tree manager, woken by the report, commits the bet and rows as proposed and acks E-50:

<!-- schema: ApplyBatch; as: tree-manager -->
```json
{"expectedRevision":1,"requestId":"commit-B-RANT","commands":[
  {"type":"bet.put","reason":"Accept proposal E-50.","sourceIds":["E-50"],
   "value":{"id":"B-RANT","kind":"outcome","rootId":"G1","targetNodeId":"P1","scopeNodeIds":["P1","F1"],"title":"A peer gets their idea out",
    "hypothesis":"Starting from a rant gets a peer closer to what they mean than their usual assistant.","outcome":"A peer recognises the draft as what they meant.",
    "protocol":{"task":"","baseline":"","successCriterion":"","questions":[],"metrics":[]},
    "dueAt":null,"phase":"explore","planVersion":1,"startSeq":0,"nextAction":"Explore what each row needs before Saturday.","review":null}},
  {"type":"deliverable.put","reason":"Accept proposal E-50.","sourceIds":["E-50"],"value":{"id":"D-RANT-P","betId":"B-RANT","title":"A peer with a real idea to write up","spec":{"kind":"person","audience":"","candidate":"","outreach":"","sessionTime":null},"acceptance":[],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]}},
  {"type":"deliverable.put","reason":"Accept proposal E-50.","sourceIds":["E-50"],"value":{"id":"D-RANT-C","betId":"B-RANT","title":"A way to show what changes for them","spec":{"kind":"communication","understand":"","feel":"","story":"","format":""},"acceptance":[],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]}},
  {"type":"deliverable.put","reason":"Accept proposal E-50.","sourceIds":["E-50"],"value":{"id":"D-RANT-F","betId":"B-RANT","title":"A rant-to-draft flow they can use","spec":{"kind":"flow","steps":[],"solutions":[]},"acceptance":[],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]}},
  {"type":"deliverable.put","reason":"Accept proposal E-50.","sourceIds":["E-50"],"value":{"id":"D-RANT-A","betId":"B-RANT","title":"An ask that shows whether they would come back","spec":{"kind":"cta","ask":"","behaviorToObserve":""},"acceptance":[],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]}},
  {"type":"ack","reportId":"E-50","disposition":"applied","summary":"B-RANT committed as proposed: one-liner hypothesis and four exploring rows."}
]}
```

## A sharper outcome bet B-SAT (after exploring)

| Field | Definition |
|---|---|
| Target + scope | G1 with P1/F1, P2/F2, P3/S1, P4 only as needed for the claimed feedback loop |
| Person | A peer who has meaningful ideas and struggles to communicate them clearly; actual participant unconfirmed |
| Problem | Translating messy thinking into purposeful communication is cognitively expensive |
| Outcome | They produce writing that faithfully communicates their intent with less effort |
| Hypothesis | A workflow that learns reusable communication criteria from feedback improves intent fidelity and effort versus their usual generic assistant |
| Flow | Rant → questions → writing → review → eval → improved writing; actual eval mechanism unknown |
| Communication | Live before/after demonstration, emphasizing that the writer remains in control of intent |
| Desired feeling | Understood rather than forced to organize their ideas manually |
| CTA | Bring a real idea, use the flow, then invite them to try another actual task; distinguish agreement from completed reuse |
| Protocol | Participant does a comparable writing task with usual method and prototype where feasible; capture differences, assistance and participant fidelity judgments |
| Questions | Q1: What changed about the draft? Q2: Which question felt unnecessary? Q3: What would prevent using it again? |
| Metrics | M1: elapsed minutes per task (actual timed values only); M2: number of clarification turns (count); M3: participant-rated fidelity 1–5 (ask both versions) |
| Success | Proposed: on an initial comparable task, participant completes it and rates fidelity at least as high with less effort; predeclare how effort is assessed before running |
| Phase | explore, due Saturday; participant and baseline not yet confirmed |

Question and metric IDs need only be unique within one bet's protocol, so Q1 here names B-SAT's Q1; another bet may have its own Q1. A bet prefix such as SAT-Q1 helps readability when several bets are discussed together; this fixture keeps Q1–Q3 and M1–M3 because later examples cite them.

Do not over-specify how BEH/CAP/evaluation works. The claim may need narrowing if the learning component is not feasible by delivery. Make that a deliberate, versioned decision.

## Parallel output bet B-QUEST

Target P1/F1, supports D-FLOW. Claim: choosing consequential questions rather than a fixed number improves intent brief quality without adding unnecessary effort. Test two variants on the same small set of representative rants; review which answers changed the brief, count clarification turns and note unresolved meaning. Artifact deliverable: question-strategy prototype and comparison. This is internal evidence until tried with users.

The bet manager writes the proposal with a stable bet ID and one artifact row with its one-liner `title`, then runs `bin/org submit b-quest.json`. `planVersion` and `startSeq` are placeholders the server overwrites on commit.

<!-- schema: Report -->
```json
{
  "kind": "bet_proposal",
  "reason": "Question strategy is a real uncertainty for D-FLOW; it merits its own internal loop.",
  "bet": {
    "id": "B-QUEST", "kind": "output", "rootId": "G1", "targetNodeId": "P1", "scopeNodeIds": ["P1", "F1"],
    "title": "Compare question strategies",
    "hypothesis": "Consequential questions improve the brief without unnecessary burden.",
    "outputGoal": "A reviewable question-strategy prototype and comparison.",
    "supportsDeliverableId": "D-FLOW",
    "protocol": {"task": "Compare two question variants on identical fixture rants.", "baseline": "Fixed-question variant",
      "successCriterion": "Review consequential differences in brief and count turns; no user-value claim.", "questions": [], "metrics": []},
    "dueAt": null, "phase": "explore", "planVersion": 1, "startSeq": 0, "nextAction": "Build rough comparison.", "review": null
  },
  "deliverables": [
    {"id": "D-QUEST", "betId": "B-QUEST", "title": "Two question strategies to compare",
     "spec": {"kind": "artifact", "desiredOutput": "Two comparable question strategy prototypes", "approach": "Test on same fixture rants", "format": "Prototype and review"},
     "acceptance": ["Comparison preserves input and records changes in output."],
     "status": "exploring", "tickets": [], "selectedArtifactIds": [], "readyEvidenceIds": []}
  ]
}
```

If the proposal (fixture report `E-12`) is accepted, the tree manager commits the bet and its row atomically and acks the report; the server assigns `planVersion` 1 and `startSeq`.

<!-- schema: ApplyBatch -->
```json
{"expectedRevision":12,"requestId":"commit-B-QUEST","commands":[
  {"type":"bet.put","reason":"Accept proposal E-12.","sourceIds":["E-12"],
   "value":{"id":"B-QUEST","kind":"output","rootId":"G1","targetNodeId":"P1","scopeNodeIds":["P1","F1"],"title":"Compare question strategies",
    "hypothesis":"Consequential questions improve the brief without unnecessary burden.","outputGoal":"A reviewable question-strategy prototype and comparison.","supportsDeliverableId":"D-FLOW",
    "protocol":{"task":"Compare two question variants on identical fixture rants.","baseline":"Fixed-question variant","successCriterion":"Review consequential differences in brief and count turns; no user-value claim.","questions":[],"metrics":[]},
    "dueAt":null,"phase":"explore","planVersion":1,"startSeq":0,"nextAction":"Build rough comparison.","review":null}},
  {"type":"deliverable.put","reason":"Accept proposal E-12.","sourceIds":["E-12"],
   "value":{"id":"D-QUEST","betId":"B-QUEST","title":"Two question strategies to compare","spec":{"kind":"artifact","desiredOutput":"Two comparable question strategy prototypes","approach":"Test on same fixture rants","format":"Prototype and review"},
    "acceptance":["Comparison preserves input and records changes in output."],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]}},
  {"type":"ack","reportId":"E-12","disposition":"applied","summary":"B-QUEST committed with one artifact row supporting D-FLOW."}
]}
```

## Parallel output bet B-STORY

Target P2/F2 (communication supports D-COMM). Claim: a real before/after example makes the distinction from generic writing assistants easier to understand than an explanation of eval internals. Test rough scripts with a peer; ask them to explain back what changes for the writer. Artifact deliverable: demo script and review. Peer comprehension does not establish outcome success.

All three can be active simultaneously. Don't replace the broad outcome bet with an output bet or invent an extra project. The bet manager submits each proposal and reads canonical committed state; no direct edits.
