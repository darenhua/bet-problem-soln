# Review and handoff to a new bet

## Inputs

Frozen B-SAT planVersion 2; RUN-1 and fictional evidence IDs from example 09. Intended success: participant produces faithful writing with less effort than baseline. Internal B-QUEST may have successful fixture comparisons, but outcome evidence remains separate. B-STORY may still be active.

## Good review recommendation

**Verdict: inconclusive.** The participant completed a revision with guidance and rated its fidelity 4/5 (E-51, E-56). They indicated it was closer to their meaning after feedback (E-59). We lack baseline fidelity and time (E-53, E-56), and four clarification turns plus assistance may impose effort (E-52/E-54). They agreed to try again (E-55), but we have no observed reuse. This supports the possibility of intent-preserving revision, not the full comparison hypothesis. One participant is not broad verification.

**Recommended tree changes** (the Review schema has no field for them, so they go in `limitations` after the label "Recommended tree changes:"):
- P2 context: the participant recognized their meaning after one correction (E-51, E-59). The run was assisted, so P2 keeps its stage (example 04): an assisted run adds context, not a stage.
- P1 context: redundant clarification suspected by operator, actual participant judgment unknown; keep open/prototyped, depending on existing evidence. Preserve evidence IDs and criterion.
- S1/P3/P4: participant asked about reuse (E-58), useful discovery, not evidence that the learning mechanism works. No stage promotion based on curiosity.
- G1 remains unverified; record why full criterion wasn't met. B-STORY and other concurrent bets remain unchanged.

**Next bet context (copy into a fresh bet-manager session):**

```
Read root G1 and previous outcome bet B-SAT, RUN-1, E-51–E-61.
We saw an assisted participant recognize intended meaning after a feedback/revision loop. Fidelity baseline and time are missing; four clarification turns and assistance leave effort unresolved. The participant agreed to a second task but hasn't done it.
Prioritize P1/F1 and P2/F2: can more consequential, fewer questions preserve intent without assistance? Use B-QUEST artifact only if accepted and versioned. Recruit a real participant and compare comparable tasks; predeclare fidelity and effort measures. Keep the broad feedback-learning branch, and don't assume BEH/CAP details.
Ask me about available participants/time and whether to run a standalone output bet or the next human-outcome bet. Shape a scoped plan; don't automatically launch or create tickets.
```

The reviewer submits this as a `review` report (`bin/org submit review.json`) once the results are persisted; the tree manager checks every cited ID against the actual entries before writing `Bet.review`. If the tree manager had not yet turned the results into observations, the reviewer would cite the results report `E-62` and `RUN-1` in `evidenceIds` instead and not wait; both are accepted as evidence.

<!-- schema: Report -->
```json
{
  "kind": "review",
  "basedOnRunIds": ["RUN-1"],
  "recommendation": {
    "verdict": "inconclusive",
    "summary": "An assisted participant completed a revision and rated fidelity 4/5 (E-51, E-56) and said it was closer to their meaning (E-59). Supports intent-preserving revision, not the full comparison hypothesis.",
    "limitations": "One participant; no baseline fidelity or time (E-53, E-56); four clarification turns plus assistance (E-52, E-54); agreed to another task without doing it (E-55). Recommended tree changes: P2 context only, stage unchanged because the run was assisted (E-51, E-59); P1 context: operator suspects redundant clarification, participant judgment unknown (E-52); S1/P3/P4 context: participant asked about reuse (E-58), no stage change; G1 stays unverified.",
    "evidenceIds": ["E-51", "E-52", "E-53", "E-54", "E-55", "E-56", "E-59"],
    "nextBetContext": "Read root G1 and previous outcome bet B-SAT, RUN-1, E-51–E-61. Prioritize P1/F1 and P2/F2: can fewer, more consequential questions preserve intent without assistance? Recruit a real participant, compare comparable tasks, predeclare fidelity and effort measures. Don't assume BEH/CAP details; ask me about participants and time before shaping."
  }
}
```

If there had been strong evidence meeting the scoped human criterion, propose climbing to the next parent problem (for example, independent repeated use) and explain what remains to verify at that level. A successful outcome bet does not prove every ancestor. A rejected bet can close and yield a better hypothesis. A premature review that declares “we won; all nodes verified” or overwrites the prior plan is a failure.

## Execution context is progress, not evidence

The reviewer's start prompt lists the bet's results sheet and, per deliverable, its one-liner, status, Linear project, observed ticket states and work report IDs. Use them to say what was built (in the "Recommended tree changes:" text and the handoff), never as `evidenceIds`: a `supported` or `rejected` review that cites only a work report or a ticket state is refused at `bin/org submit`.

## Supported and rejected, in one line each

- **Supported** (fictional): an unassisted participant met F2's criterion for one task. Recommend F2 `supported` with its `verificationScope` narrowed to that participant and task, parents unchanged; the handoff climbs to P2 (does it hold for a second person, timed?).
- **Rejected** (fictional): the participant found the questions beside the point. Recommend F1 keeps its stage, its `context` records the failed question set as a candidate that did not work, and nothing is `invalidated`; the handoff carries a refined hypothesis for the same problem.

Either way the tree manager stores the review verbatim, applies the stage changes and closes only this bet in one batch; the page then shows the handoff behind **Copy next-bet prompt**, which binds a fresh bet-manager session to a new bet ID and asks for a one-liner hypothesis with one-liner exploring deliverables.
