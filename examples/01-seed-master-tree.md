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

Do not copy this outline's structure or wording. A real tree follows the user's own rant, uses the fewest meaningful problems, and adds a flow or system only where the rant needs one, not under every bullet.

The root describes the human value, not a chatbot feature. P1 and P2 are required for an initial before/after demonstration. P3 and P4 describe the longer-term learning mechanism; don't erase them to fit Saturday. C1 is intentionally open because how criteria are evaluated and applied is not specified. BEH/CAP/Jev are captured as unknown domain terms in context, not interpreted as architecture.

## Narrow path

For Saturday: G1 → P2/F2, with P1/F1, P3/S1 and P4 as selected scope if the claim explicitly includes reusable feedback; cut any extra infrastructure that is not needed to test a real writing task. A baseline generic assistant, one participant, one meaningful draft and one feedback/revision cycle are a possible test. The human decides the exact claim. This slice lives only in the read-back; no node field holds it.

## Commit the accepted outline

First preserve the raw rant as a report (`bin/org submit rant.json`); it becomes the source entry, here fixture `E-1`.

<!-- schema: Report; as: tree-manager; id: E-1 -->
```json
{"kind":"context","text":"Seed rant (verbatim): I want to build a writing agent that turns rants and conversations into structured, purposeful communication. ... BEH and CAP matter but I'll define them later. ...","refs":[]}
```

The tree manager then proposes the outline and reads it back. If the user corrects it, the correction becomes another `context` report (say `E-2`), and the next proposed batch is a new full batch on the current revision with a fresh `requestId`, citing `E-1` and `E-2` in `sourceIds`. Nothing is applied until the user accepts. Then the tree manager applies every node in one batch (`bin/org apply seed.json`; the batch carries no `actor`, the CLI adds it from the binding) and acks every report it handled, one ack per report. Two nodes are shown; the other seven follow the same shape in the same `commands` list.

<!-- schema: ApplyBatch; as: tree-manager -->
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
      "verificationScope":"Initial pilot; refine criterion in a bet.","stage":"framed","evidenceIds":[]}},
    {"type":"ack","reportId":"E-1","disposition":"applied","summary":"Seed rant committed as the accepted nine-node outline under G1."}
  ]
}
```

## Read my codebase

Later the user says in the tree-manager pane: “read my codebase at ~/code/writing-agent.” Two sources, two meanings:

- **Intent: the user's own messages.** `node <organizer>/scripts/user-turns.mjs ~/code/writing-agent` lists only the turns the user typed in that repo's Claude Code sessions, each with `file` and `line` (Claude's replies, tool results, hook text and plugin wakes are left out). Quote the ones that bear on the tree verbatim.
- **What exists: the code.** Read it to learn what was built. Claude's reply in the same transcript, “Done: the brief now preserves intent”, is a claim about the code, not intent and not evidence; neither is a passing unit test of a human claim.

The quotes become a `context` report first, so they have a source ID (fixture `E-2`):

<!-- schema: Report; as: tree-manager; id: E-2 -->
```json
{"kind":"context","text":"User's own messages in ~/code/writing-agent sessions (verbatim). s1.jsonl:14 (2026-11-28): \"the questions should only be ones whose answer would change the draft\". s2.jsonl:3 (2026-12-01): \"I don't care about a UI yet, the brief file is what I review and correct\". Code read at commit 3f2a91c: src/brief.ts turns a rant into at most three questions and writes brief.md; no user has run it.","refs":[{"label":"s1.jsonl:14","uri":"/home/u/.claude/projects/-home-u-code-writing-agent/s1.jsonl#L14"},{"label":"s2.jsonl:3","uri":"/home/u/.claude/projects/-home-u-code-writing-agent/s2.jsonl#L3"},{"label":"src/brief.ts@3f2a91c","uri":"/home/u/code/writing-agent/src/brief.ts"}]}
```

Read-back, before writing anything: “Your messages say the brief file is what you review, and questions must change the draft; P1 already says that, so it stays. The code has a working brief generator, so F1 can move to prototyped with the code as its artifact; no one has used it, so nothing goes past prototyped. Accept?” The user accepts, so one batch records the code as an artifact entry and cites it by label. Had the user declined, the tree manager would ack `E-2` `recorded` and change nothing.

<!-- schema: ApplyBatch; as: tree-manager -->
```json
{
  "expectedRevision": 3,
  "requestId": "codebase-writing-agent-1",
  "commands": [
    {"type":"entry.add","scope":{"rootId":"G1","nodeId":"F1"},"as":"$code",
     "data":{"kind":"artifact","label":"Intent-brief generator (existing code)","approach":"Rant → at most three questions → brief.md the user reviews","refs":[{"label":"src/brief.ts","uri":"/home/u/code/writing-agent/src/brief.ts","version":"3f2a91c"}]}},
    {"type":"node.put","reason":"Read my codebase: the generator exists (artifact); the user's own messages (E-2) say the brief file is what they review. No user run, so prototyped only.","sourceIds":["E-2","$code"],
     "value":{"id":"F1","parentId":"P1","kind":"flow","title":"Turn rant into a usable intent brief",
      "problem":"A user needs to inspect and correct meaning before drafting.",
      "rationale":"An explicit brief helps downstream drafting.",
      "context":"User (E-2): the brief file is what they review and correct; no UI yet. Code at 3f2a91c writes brief.md from a rant with at most three questions; nobody has used it.",
      "candidateSolution":"Rant → selected questions → editable intent brief.","dependsOnIds":[],
      "criterion":"Given a real rant, participant confirms/corrects the brief and continues.",
      "verificationScope":"Initial pilot; refine criterion in a bet.","stage":"prototyped","evidenceIds":["$code"]}},
    {"type":"ack","reportId":"E-2","disposition":"applied","summary":"Codebase read accepted: F1 prototyped on the existing generator; P1 unchanged, it already says questions must change the draft."}
  ]
}
```

On the page F1 now reads prototyped, and G1 shows how far its branches have come from that one artifact. Without git history, version the artifact by a content hash of the file. Code the user's own messages reject (say, a web UI they said they do not want yet) is not adopted into any node; name it in the read-back and the ack instead. A bad codebase read frames a node from Claude's summary of the code, marks F1 supported because tests pass, or quotes a message without its file and line.

## Bad seed (negative example)

A tree containing “Business growth → monetization → build React → database → build eval engine → done” does not express the user's desired human outcome or preserve uncertainty. A seed that marks nodes verified or assigns meanings to BEH/CAP invents evidence or intent. A root containing only Saturday's feature list discards the motivating master plan.
