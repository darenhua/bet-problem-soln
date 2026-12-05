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

## Bad seed (negative example)

A tree containing “Business growth → monetization → build React → database → build eval engine → done” does not express the user's desired human outcome or preserve uncertainty. A seed that marks nodes verified or assigns meanings to BEH/CAP invents evidence or intent. A root containing only Saturday's feature list discards the motivating master plan.
