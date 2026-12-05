# Explore backward from the person and experience

## Initial bet table

B-SAT planVersion 1: target person unconfirmed, generic before/after demo, tentative rant/question/draft/review/eval flow, CTA “would you use this again?” The outcome claim is faithful writing with less effort. Flow technical details unresolved.

## Day / hour 1: work backward

- Rant: “I want them to feel that I understood what they meant. They shouldn't have to learn the eval system first. Can they bring their own idea instead of me presenting a prepared prompt?”
- Prototype A: show an example draft and ask a peer what is distinctive. Peer says it looks like a generic writing assistant. This is rehearsal feedback, not proof of user value.
- Prototype B: show the original messy rant, the corrected intent brief, the feedback and a revised draft. Peer correctly explains the intended improvement, but this still doesn't establish the actual benefit.
- Recruitment: contact a peer who has a real writing task now; don't wait until technical flow is polished.

## Read a prototype and the session that built it

The user points at `~/code/rant-demo`, a prototype built in another Claude Code session. Its code is a page with a rant box, a fixed five-question wizard and a polished-draft pane: that is what exists. The intent is in the user's own turns of that session, under `~/.claude/projects/` in the folder named after the session's working directory with every character other than a letter or digit as `-` (here `-home-dev-code-rant-demo`; list the folder, a worktree has its own). User turns are lines with `"type":"user"` and no `isMeta`, `isSidechain` or `isCompactSummary` (Claude wrote those), whose content is a string or `text` blocks; skip `tool_result` blocks and wrappers such as `<task-notification>`:

```sh
jq -r 'select(.type=="user" and (.isMeta|not) and (.isSidechain|not) and (.isCompactSummary|not)) | .message.content
  | if type=="string" then . else (map(select(.type=="text").text) | join("\n")) end
  | select(length > 0 and (test("^<(task-notification|local-command|system-reminder)") | not))' \
  ~/.claude/projects/-home-dev-code-rant-demo/*.jsonl
```

Claude's replies in that session ("I added a five-question wizard") say what was built, never what was meant. The bet manager quotes the user's words, with the transcript as the source, in a `context` report:

<!-- schema: Report; as: bet-manager:B-SAT; id: E-40 -->
```json
{"kind":"context","text":"User's own words in the rant-demo session (user turns only): \u201cDon't make them answer five questions, ask only the one that changes the draft.\u201d and \u201cThe point is they see their own words come back, not a polished essay.\u201d The prototype's code has a fixed five-question wizard and a polished-draft pane; Claude's replies there describe that wizard, which is what was built, not what was meant. Bears on P1 (which questions matter) and on D-FLOW / D-COMM.","refs":[{"label":"rant-demo session, user turns","uri":"~/.claude/projects/-home-dev-code-rant-demo/3f2a9c.jsonl"},{"label":"rant-demo prototype","uri":"~/code/rant-demo"}]}
```

and turns them into sharper one-liners: a `plan_patch` on the current plan with the full rows, only `title` changed.

<!-- schema: Report; as: bet-manager:B-SAT; id: E-41 -->
```json
{"kind":"plan_patch","basePlanVersion":1,"reason":"Sharper one-liners from the user's own words in the rant-demo session (E-40).","refs":[{"label":"rant-demo session, user turns","uri":"~/.claude/projects/-home-dev-code-rant-demo/3f2a9c.jsonl"},{"label":"rant-demo prototype","uri":"~/code/rant-demo"}],"patch":{},"deliverables":[{"id":"D-FLOW","betId":"B-SAT","title":"One consequential question, then a draft in their own words","spec":{"kind":"flow","steps":["Rant","Questions","Writing","Review","Eval","Improved writing"],"solutions":[{"nodeId":"F1","approach":"Explore a correctable intent brief."},{"nodeId":"F2","approach":"Expose draft and feedback-driven revision."},{"nodeId":"S1","approach":"Explore preserving accepted criteria; BEH/CAP undefined."}]},"acceptance":["Representative task can complete; draft and revision visible."],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]},{"id":"D-COMM","betId":"B-SAT","title":"Show their own words coming back in the draft","spec":{"kind":"communication","understand":"The writing workflow preserves intended meaning and improves through feedback.","feel":"Understood rather than forced to organize every thought.","story":"Live before-and-after.","format":"Short live demo"},"acceptance":["Peer can explain intended benefit after rehearsal."],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]}]}
```

The tree manager reads the quoted intent as the user's, not as a fact about the code: it records it in P1's context, takes the sharper titles (a title is not a design change, so the plan stays v1) and acks both.

<!-- schema: ApplyBatch; as: tree-manager -->
```json
{"expectedRevision":2,"requestId":"reconcile-E40-E41","commands":[{"type":"node.put","reason":"User intent quoted in E-40: ask only the consequential question.","sourceIds":["E-40"],"value":{"id":"P1","parentId":"G1","kind":"subproblem","title":"Clarify intent with low effort","problem":"Raw thinking omits consequential intent; excessive questioning can become a burden.","rationale":"Faithful writing depends on recovering intent without exhausting the writer.","context":"Natural rants and conversation; which questions matter remains unknown. The user wants only the question that changes the draft asked (rant-demo session, E-40); the five-question wizard built so far is not the intent.","candidateSolution":"Explore asking consequential questions.","dependsOnIds":[],"criterion":"Representative users confirm intent is captured and can proceed without burdensome clarification.","verificationScope":"Initial pilot; refine criterion in a bet.","stage":"framed","evidenceIds":[]}},{"type":"deliverable.put","reason":"Sharper one-liner from E-41.","sourceIds":["E-41","E-40"],"value":{"id":"D-FLOW","betId":"B-SAT","title":"One consequential question, then a draft in their own words","spec":{"kind":"flow","steps":["Rant","Questions","Writing","Review","Eval","Improved writing"],"solutions":[{"nodeId":"F1","approach":"Explore a correctable intent brief."},{"nodeId":"F2","approach":"Expose draft and feedback-driven revision."},{"nodeId":"S1","approach":"Explore preserving accepted criteria; BEH/CAP undefined."}]},"acceptance":["Representative task can complete; draft and revision visible."],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]}},{"type":"deliverable.put","reason":"Sharper one-liner from E-41.","sourceIds":["E-41","E-40"],"value":{"id":"D-COMM","betId":"B-SAT","title":"Show their own words coming back in the draft","spec":{"kind":"communication","understand":"The writing workflow preserves intended meaning and improves through feedback.","feel":"Understood rather than forced to organize every thought.","story":"Live before-and-after.","format":"Short live demo"},"acceptance":["Peer can explain intended benefit after rehearsal."],"status":"exploring","tickets":[],"selectedArtifactIds":[],"readyEvidenceIds":[]}},{"type":"ack","reportId":"E-40","disposition":"applied","summary":"P1 context records the user's intent; the wizard is not it."},{"type":"ack","reportId":"E-41","disposition":"applied","summary":"D-FLOW and D-COMM one-liners sharpened."}]}
```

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
