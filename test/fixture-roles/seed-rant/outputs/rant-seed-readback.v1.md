# Seed read-back v1: "Writing Eval System" rant

Source: context report `E-b32baad0` (your handwritten note, verbatim). Proposed batch:
`/tmp/claude-1000/s/604217136707/scratchpad/roles/out/rant-seed-batch.v1.json` (expectedRevision 1, 9 `node.put` + 1 ack). Nothing is applied yet.

## Outline

```
G1 [goal, framed] Go from RANTS in voice + convo to structured, intentful, purposeful communication
├─ P1 [subproblem, framed] Show good writing can be produced how the user wants it        ("CAP first")
│  ├─ S1 [system, framed] Writing evals from demo cases of good writing
│  └─ F1 [flow, framed] Reach the correct response by choosing the right questions from an action space
├─ P2 [subproblem, open] Let trial and error inform BEH and keep adjusting it
│  └─ S2 [system, open] Keep BEH agent maintained, queryable and re-evaluated in a loop against Atlas's tree
└─ P3 [subproblem, framed] Make review produce new evals and better writing           (depends on S1)
   ├─ F2 [flow, open] Pick the action space on review and get new evals              (depends on S1)
   └─ S3 [system, open] RL on eval and RL on the writing quality                     (depends on S1, F2)
```

## Story

You want your RANTS, in voice and in conversation, to come out as structured, intentful, purposeful
communication that still carries how you think and how you like to communicate. That is the root (G1).
"Writing Eval System" is how you propose to get there, so it is G1's candidate solution, not the goal.
The note has three bullets after the opening one, and each became a branch. The first is what you
said comes first: show that good writing can be produced the way you want it (P1). It does that with
writing evals built from demo cases (S1), and by reaching the correct response through choosing an
action space of the right questions (F1). The second is BEH, which trial and error informs and which
keeps being adjusted to the reason you are writing at the time (P2). An agent keeps it maintained,
queryable and re-evaluated in a loop against Atlas's tree (S2). The third is review: picking the
action space on review makes new evals (F2), which feed RL on eval and RL on the writing quality (S3).
Review builds on the evals from the first branch, so P3, F2 and S3 depend on S1.

## Narrow path (a slice, not the plan)

You wrote "CAP first", so the first slice is G1 → P1 → S1 + F1: a few demo cases of good writing as
evals, and one real RANT taken through chosen questions to a response you call correct. P2 (BEH) and
P3 (review → new evals → RL) stay in the master tree as branches you care about. They are not cut;
they are just not first. You decide the exact claim and how it is judged.

## Deliberately left unknown

- **BEH and CAP**: not defined. P1 is filed "under CAP" only because your "CAP first:" line introduces
  it. If CAP means something else, P1's title and problem still stand. P2 is open until you define BEH.
- **"BEH and CAP: Archivist and Librarian"**: kept only as a quote in context. I did not assign either
  role to any branch or say which one goes with which.
- **Action space**: one undefined concept that appears in both F1 and F2. What it contains and who
  picks from it are open.
- **Atlas's tree**: context only (your existing Semantic Atlas), not a node. How S2 uses it is open.
- **What makes a response "correct"**, what an eval contains and how it judges, and what RL trains on
  which signal: all open.
- **Uncertain readings**: "fancy [?]" and "the user wants [?] writing at a time for a reason". Both
  are quoted with their `[?]`, and no criterion depends on them.
- **No evidence, baselines, thresholds or participants.** Every criterion is your own judgment on
  your real RANTS or demo cases. Every stage is open or framed.

## Questions that would change the tree (at most three)

1. "BEH and CAP: Archivist and Librarian": is that a pairing (BEH↔Archivist, CAP↔Librarian), or are
   both roles involved in both? The answer decides whether S2 and S1 belong to particular agents.
2. Who picks the action space on review: you or an agent? The answer decides whether F2 is your
   interaction or an internal system.
3. Is the action space in F1 (choosing the right questions) the same thing as the one picked on review
   (F2)? If it is, it may deserve its own shared node.
