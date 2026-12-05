# Saturday workspace: reconcile read-back (batch prepared, not applied)

Batch: `sat-reconcile-batch.v1.json`, `expectedRevision` 8, 30 commands. I ran the reducer on a copy of the state: it accepts the batch (no invariant errors) and leaves no reports pending. Observation entries get their ids only when the batch is applied, so below they are named by batch label (`$obs_…`).

I recorded your correction word for word as report **E-90bf7c33**. Where it disagrees with an older report, the correction wins.

## What changes, and why

- **New node P1-READER, "Capture who the reader is and what they already know"**, a child of P1, stage `open`, no evidence (E-90bf7c33). You said missing reader context is intent, not drafting, so it sits under P1 and nothing goes onto P2. Two other reports found the same thing, the bet manager's context report E-0b88cd5d and the work report E-8918c8a7, so all three feed this one node instead of adding duplicates. The node keeps "half" as your own estimate: nobody has counted the notes yet. I wrote the criterion myself and labelled it a draft.
- **Run E-1293c930 is recorded as 15 observation entries**, copied word for word from results report E-936d444a. Each keeps its provenance: operator readings stay "reported", what the participant said stays "participant_said".
- **B-SAT now holds the reviewer's review** (E-4f160b4d). The verdict is inconclusive and the text is unchanged. I only added the new observation entries (`$obs_outcome`, `$obs_M2`, `$obs_M3`, `$obs_Q1`) to its evidence list. B-SAT moves to the review phase and is not closed: the next step is your call. Its plan stays at version 1.
- **B-CRIT and its deliverable D-CRIT are committed exactly as proposed** (E-4f9d683e). It is an output bet aimed at P3 that supports D-FLOW, in the explore phase, at plan version 1.
- **Notes added to four nodes; no stage changes:**
  - **P1:** clarification burden is still open. The run had 4 clarification turns, and the participant was never asked which questions felt unnecessary (`$obs_M2`, `$obs_Q2`, E-936d444a).
  - **P2:** replaces the out-of-date "No user feedback yet" with what the one assisted participant said: "felt much closer to what they meant", rated 4/5, no baseline rating. What was corrected is left unclassified (`$obs_Q1`, `$obs_M3`, E-936d444a).
  - **F1:** a v1 prototype was reported but has not been seen (E-8918c8a7).
  - **F2:** the assisted correct-and-revise step, and the revision button freezing once (`$obs_outcome`, `$obs_bug`).
- **Every pending report is acknowledged.** Five are marked applied. Ticket report E-62624a83 (FIXTURE-301 Done) is marked recorded: it shows workflow state only. Work report E-8918c8a7 is marked needs-follow-up because of the missing prototype file (see below).

## What I deliberately did not do

- **No node moves to supported or verified.** That follows E-90bf7c33.
- **No node gets evidence attached.** That was my choice, not part of your correction. The reviewer suggested attaching the Q1 and M3 observations to P2/F2 as evidence; I recorded them as context only, and the acknowledgement of E-4f160b4d says so.
- **I did not link the margin-notes finding to P2/F2.** E-0b88cd5d suggested that link; your correction overrides it.
- **I left the run's "missed the audience" moment unclassified.** Your correction is about your margin notes, not this run, and the moment is the operator's reading. P1-READER mentions it only as "possibly related", P2 records it without a label, and question 3 asks you to decide.
- **No artifact recorded for the intent-brief prototype, and nothing adopted into D-FLOW.** `fixtures/intent-brief-v1.md` (E-8918c8a7) does not exist, so F1 stays `framed`.
- **FIXTURE-301 is not linked to D-FLOW.** No report gives its URL or title.
- **No other bet was edited.** B-SAT's, B-QUEST's and B-STORY's scopes are unchanged, and P1-READER is not added to any bet. P3 is unchanged.

## The unsubmitted B-CRIT plan_patch

Applying this batch unblocks it. Before the batch, the reducer rejects it ("a plan_patch must be scoped to an existing bet"). After the batch it accepts it, and its `basePlanVersion` 1 matches. It fits your correction: it counts margin notes as reader-context or wording, and it changes only B-CRIT's protocol and next action. When the tree manager applies it, B-CRIT moves to plan version 2. It does not add P1-READER to B-CRIT's scope; the bet manager may want to, since metric CRIT-M4 checks your "half" estimate. I did not submit it.

## Questions (at most three)

1. **Should B-SAT close as inconclusive, or iterate as plan version 2,** narrowed to P1/F1 and P2/F2 with a baseline arm, as the reviewer suggests?
2. **Is my draft criterion for P1-READER right?** It reads: "the brief states who the reader is and what they already know, and the writer confirms or corrects it before drafting." Once a criterion is agreed, the node can move from `open` to `framed`.
3. **Should the run's one correction count as a P1-READER case?** That is the operator's reading that the first draft "missed the audience." The alternative is to treat it as drafting under P2/F2.
