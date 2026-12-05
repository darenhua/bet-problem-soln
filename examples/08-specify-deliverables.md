# Specifications and tickets

The bet manager generates these only after exploration resolves enough uncertainty. The following issue identifiers are **fixtures**, not real Linear issues. Real agent must use the Linear MCP (DREAM workspace) and capture actual returned IDs/URLs after authorization.

| Deliverable | Concrete specification | Acceptance | Example linked issue |
|---|---|---|---|
| Person D-PERSON | Recruit one peer with an actual writing task and existing method; confirm time and consent for notes | Real participant and time confirmed; task fits audience | FIXTURE-100 |
| Flow D-FLOW | Make one end-to-end testable interaction: rant → clarify → draft → user feedback → revised draft. Preserve actual versions for comparison; evaluator internals remain user's design decision | Representative task can complete, draft/feedback visible, revision saved, blocking errors documented | FIXTURE-101 |
| Communication D-COMM | Prepare a live before/after narrative centered on preserving intent, not technical explanation | Peer can explain the purpose back; demo is rehearsed and linked | FIXTURE-102 |
| CTA D-CTA | Prepare neutral task instructions and invite a second actual use; record response separately from reuse | Exact ask and observation method written | FIXTURE-103 |

## Flow subproblem mapping

| Node | Solution approach to be specified with user |
|---|---|
| F1 | Accept rant and selected answers; expose a correctable brief |
| F2 | Produce draft from brief; permit explicit feedback and revision |
| S1 | Preserve accepted feedback/criteria as a versioned input if required by test |
| C1 | Unknown until user defines BEH/CAP and evaluation details; don't invent a design |

## Example ticket draft

**Title:** Make the intent-brief → draft → revision flow demoable.

**Why:** B-SAT needs a participant to compare actual intent fidelity rather than a generic scripted demo.

**Scope:** One task, capture original rant, ask chosen questions, show editable brief, generate draft, take one feedback input, show revised draft. No generic eval framework or persistence beyond what the test requires.

**Acceptance:** Complete the flow on representative input; record original/revised artifact refs; provide clear error/blocker behavior; no invented evaluation output; preserve the real test path. Associated nodes F1/F2 and deliverable D-FLOW. Link real issue only once CLI confirms creation.

## Readiness distinction

After FIXTURE-101 is Done, D-FLOW may still be `specified` if the acceptance checks were not reviewed. Once an actual artifact version is adopted and checks satisfy acceptance, mark ready with evidence. D-PERSON can become ready earlier, while flow is exploring. Do not treat any of this as external outcome proof.
