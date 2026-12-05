# Seed master tree — writing agent

## Input (fictionalized from the user's idea)

“I want to build a writing agent that turns rants and conversations into structured, purposeful communication. It should learn communication criteria from my feedback, ask useful questions and improve writing instead of just writing fancy prose. BEH and CAP matter but I’ll define them later. I want to test it at the hackathon; a peer could bring an actual idea. Long term I want to preserve what the system learns, not just improve this one draft. I don't know if the right questions or evals are the bottleneck.”

## Good initial outline

```
G1 [goal, framed] Communicate meaningful ideas faithfully with less effort
├─ P1 [subproblem, framed] Clarify intent without excessive questioning
│  └─ F1 [flow, framed] Turn an unstructured rant into a usable intent brief
├─ P2 [subproblem, framed] Translate intent into purposeful writing
│  └─ F2 [flow, framed] Produce and review a draft against the intended meaning
├─ P3 [subproblem, framed] Turn feedback into reusable communication criteria
│  └─ S1 [system, framed] Preserve accepted criteria across revisions
│     └─ C1 [component, open] Evaluate a draft against a criterion
└─ P4 [subproblem, framed] Improve writing using accumulated feedback
```

The root describes the human value, not a chatbot feature. P1 and P2 are required for an initial before/after demonstration. P3 and P4 describe the longer-term learning mechanism; don't erase them to fit Saturday. C1 is intentionally open because how criteria are evaluated and applied is not specified. BEH/CAP/Jev are captured as unknown domain terms in context, not interpreted as architecture.

## Narrow path

For Saturday: G1 → P2/F2, with P1/F1, P3/S1 and P4 as selected scope if the claim explicitly includes reusable feedback; cut any extra infrastructure that is not needed to test a real writing task. A baseline generic assistant, one participant, one meaningful draft and one feedback/revision cycle are a possible test. The human decides the exact claim.

## Commit the accepted outline

First preserve the raw rant as a report (`bin/org submit rant.json`); it becomes the source entry, here fixture `E-1`.

<!-- schema: Report -->
```json
{"kind":"context","text":"Seed rant (verbatim): I want to build a writing agent that turns rants and conversations into structured, purposeful communication. ... BEH and CAP matter but I'll define them later. ...","refs":[]}
```

After the user accepts the outline, the tree manager applies every node in one batch (`bin/org apply seed.json`). Two nodes are shown; the other seven follow the same shape in the same `commands` list.

<!-- schema: ApplyBatch -->
```json
{
  "expectedRevision": 1,
  "requestId": "seed-G1-v1",
  "commands": [
    {"type":"node.put","reason":"Accepted seed outline: root states the human value.","sourceIds":["E-1"],
     "value":{"id":"G1","parentId":null,"kind":"goal","title":"Communicate meaningful ideas faithfully with less effort",
      "problem":"Translating messy thinking into purposeful writing is cognitively expensive.",
      "rationale":"Help people make meaningful ideas usable by others.",
      "context":"User wants a feedback-aware writing agent; actual human benefit remains unknown. BEH, CAP and Jev are undefined.",
      "candidateSolution":"Explore a writing workflow that learns from feedback.","dependsOnIds":[],
      "criterion":"Target users complete a comparable real writing task with at least as much fidelity and less effort than baseline.",
      "verificationScope":"Initial pilot; refine criterion in a bet.","stage":"framed","evidenceIds":[]}},
    {"type":"node.put","reason":"Accepted seed outline: clarification is a distinct obstacle.","sourceIds":["E-1"],
     "value":{"id":"P1","parentId":"G1","kind":"subproblem","title":"Clarify intent with low effort",
      "problem":"Raw thinking omits consequential intent; excessive questioning can become a burden.",
      "rationale":"Faithful writing depends on recovering intent without exhausting the writer.",
      "context":"Natural rants and conversation; which questions matter remains unknown.",
      "candidateSolution":"Explore asking consequential questions.","dependsOnIds":[],
      "criterion":"Representative users confirm intent is captured and can proceed without burdensome clarification.",
      "verificationScope":"Initial pilot; refine criterion in a bet.","stage":"framed","evidenceIds":[]}}
  ]
}
```

## Bad seed (negative example)

A tree containing “Business growth → monetization → build React → database → build eval engine → done” does not express the user's desired human outcome or preserve uncertainty. A seed that marks nodes verified or assigns meanings to BEH/CAP invents evidence or intent. A root containing only Saturday's feature list discards the motivating master plan.
