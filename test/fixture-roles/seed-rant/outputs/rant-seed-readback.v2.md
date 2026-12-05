# Seed read-back v2: "Writing Eval System" rant, corrected

Sources: context reports `E-b32baad0` (your note, verbatim) and `E-c99ff4bd` (your correction, verbatim).
Proposed batch: `/tmp/claude-1000/s/604217136707/scratchpad/roles/out/rant-seed-batch.v2.json`
(expectedRevision 2, 7 `node.put` + 2 acks). v1 was never applied, so v2 is a full seed, not a delta.
Nothing is applied yet.

## Outline

```
G1 [goal, framed] Communicate what I actually think, faithfully, without the effort of organizing it myself
├─ P1 [subproblem, framed] Recover the intent raw rants leave out                 ("CAP first")
│  ├─ F1 [flow, framed] Reach the correct response by choosing the right questions from an action space
│  └─ S1 [system, framed] Writing evals from demo cases of good writing
├─ P2 [subproblem, framed] Stay aligned with why I am writing at the time
└─ P3 [subproblem, framed] Make review produce new evals and better writing         (depends on S1)
   └─ F2 [flow, open] Review picks from the action space and yields new evals      (depends on S1)
```

## What changed from v1

- **G1**: now the value you get, in your words. The conversion from RANTS to structured, intentful,
  purposeful communication moved into the candidate solution, next to "Writing Eval System". The
  criterion is your own judgment on a real RANT.
- **P1**: now the obstacle. Your raw rants leave out intent, and a draft only sounds right if the
  right questions recover it. F1 and S1 stay under it.
- **P2**: now "stay aligned with why I am writing at the time", which changes as you go. BEH, trial
  and error, Atlas's tree and "Archivist and Librarian" are quoted in its context, uninterpreted. Its
  candidate solution is "undecided". **S2 is dropped, not replaced.** The rant names nothing for a
  component to do except the BEH loop you rejected, so any component I wrote would have been invented.
- **P3**: RL on eval and RL on the writing quality moved into its candidate solution. F2 is its only
  child, and P3 still depends on S1. **S3 is dropped.**
- IDs are unchanged. S2 and S3 never reached the tree, so nothing is retired.

## Story

You want to communicate what you actually think, faithfully, without the effort of organizing it
yourself (G1). Your proposed way there is a Writing Eval System: evals that materialize how you think
and how you like to communicate. You said "CAP first", and the first obstacle is that your raw rants
leave out intent (P1). A draft only sounds right once the right questions, chosen from an action space,
recover that intent (F1), and writing evals built from demo cases of good writing check it (S1). The
second obstacle is that why you are writing changes as you go, and communication has to stay aligned
with the reason you have now (P2). The third is that review does not yet feed back (P3): picking from
the action space on review should yield new evals (F2), and RL on those evals and on the writing
quality should improve both. Review builds on the evals, so P3 and F2 depend on S1.

## Narrow path (a slice, not the plan)

"CAP first" points the first slice at G1 → P1 → F1 + S1. One possible test: a handful of your demo
cases as evals, and one real RANT taken through chosen questions to a draft you judge carries your
intent. P2 and P3 stay in the master tree; they are not cut. You set the actual claim and how it is
judged.

## Deliberately left unknown

- **BEH and CAP**: not defined. P1 is filed "under CAP" only because your "CAP first:" line introduces
  it, and its title and problem would stand if CAP meant something else.
- **"BEH and CAP: Archivist and Librarian"**, and the struck-out "Archivist" above it: quoted in G1
  and P2 context. No role is assigned to any node.
- **"Agent maintained and queryable and constantly loop re-evaluated ... adjust them"**: no stated
  subject, plural "them". Quoted in P2, not read as a design.
- **Action space**: one undefined concept, recorded as shared by F1 and F2 in every node that uses
  it. What it contains is open.
- **Atlas's tree**: context only (your existing Semantic Atlas).
- **How P2 is solved**: no mechanism and no child node.
- **What makes a response "correct"**, what an eval contains and how it judges, and how RL would work
  (what it trains, on which signal): all open.
- **Uncertain readings**: "fancy [?]" and "wants [?]" are quoted with their marks. P2's rationale and
  criterion rely only on "writing at a time for a reason", which both readings share.
- **No evidence, baselines, thresholds or participants.** Every stage is open or framed, and every
  criterion is your own judgment.

## Questions that would change the tree (at most three)

1. In the BEH line, what does "them" refer to: BEH, BEH and CAP, or the evals? If it covers CAP or
   the evals, P2's alignment reaches into P1 and S1 and may need links to them.
2. Who picks from the action space on review: you or an agent? The answer decides whether F2 is your
   interaction (it then becomes framed) or an internal system.
3. "BEH and CAP: Archivist and Librarian": is that a pairing, or are both roles involved in both? It
   decides whether any branch belongs to a particular existing agent.

(The v1 question about whether F1 and F2 share the action space is dropped. v2 records it as shared,
in context.)
