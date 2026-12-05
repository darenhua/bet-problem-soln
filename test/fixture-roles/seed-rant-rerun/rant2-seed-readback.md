# Seed read-back: Writing Eval System

Source: your rant, saved word for word as report `E-6b3cedbf` (workspace revision 1). Proposed batch:
`rant2-seed-batch.json`, request `seed-writing-eval-G1-r1`, on revision 1. **Nothing is applied yet.**

## Proposed outline

```
G1 [goal, framed] Rants become communication that says what I mean, for the reason I mean it
├─ P1 [subproblem, framed] Show that writing the user calls good can be produced the way they want
│  └─ F1 [flow, open] A rant goes in, the user answers the right questions, and the writing they wanted comes out
├─ P2 [subproblem, open] Keep what trial and error teaches about the user's writing current with why it exists
└─ P3 [subproblem, open] Make the user's reviews improve the writing over time
```

## The story

You want your rants (spoken, or in conversation) to become structured, purposeful communication that
reflects how you think. The writing eval system is your proposed way to get there, so it is G1's
candidate solution, not its title. Each of the other three bullets in your note became one problem:

- **P1** comes from "CAP first": demo cases showing good writing can be produced the way you want. It
  is framed because you stated both the problem and the test (good writing, "how I want it to").
- **F1** is the one interaction your note describes: a rant goes in, the right questions get asked, and
  the writing you meant comes out. It is open because the note doesn't say which questions count as
  "right" or how they get chosen.
- **P2** comes from the BEH bullet: what trial and error teaches is kept up to date, can be queried,
  and is re-checked against why each piece of writing exists (your Atlas tree). It is open because the
  note gives no test for it.
- **P3** comes from the Review bullet: the choices you make when reviewing become new evals. "RL on
  eval, RL on the writing quality" is in P3's candidate solution, not a node of its own. It is open
  because the note doesn't say how improvement would be measured.

Archivist, Librarian, Atlas's tree and RL are kept as context or candidate solutions, not as nodes. No
node is past framed and no node cites evidence.

## Narrow slice (lives only in this read-back)

G1 → P1 → F1. Take a few of your real rants as demo cases, run each one through the questions, and see
whether you call the result good and the way you wanted it. That is the "CAP first" demonstration. P2
and P3 stay in the master plan: they are what makes the system learn over time, and the first demo
doesn't need them. Add P3 to the slice only if you want the demo to also show the writing improving
from your reviews.

## Unknowns I left open (not guessed)

- **BEH and CAP:** neither is defined. The note pairs them with "Archivist and Librarian", which I did
  not treat as a definition. P1 and P2 are titled from the words around each term, and neither node
  claims to *be* CAP or BEH.
- **Uncertain readings:** "fancy [?]" (P1) and "wants [?]" (P2). No title, problem or criterion
  depends on either word.
- **Struck word:** "~~Archivist~~ [?]" is kept in the source and not used.
- **Dependencies:** none set. P3's "new evals" could build on P1's writing evals, but only if CAP
  means P1. I left the edge out instead of assuming that.
- **Who it serves:** the note says "you" and "the user". I took that to be you alone; whether others
  are meant is not stated.

## Questions that would change the tree

1. Does P3 depend on P1, so that review creates evals only once the demo cases exist?
2. Are BEH and CAP the names of P2 and P1, or something else? If you say what they mean, the nodes
   can be renamed or re-parented.
