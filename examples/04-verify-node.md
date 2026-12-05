# Verification stages are scoped claims

The following evidence is fictional and illustrates different standards.

| Event | Defensible update | Not justified |
|---|---|---|
| Ticket FIXTURE-101 Done | UI displays completed ticket; record progress | F1 or G1 verified |
| v1 prototype generates editable briefs for two fixtures | F1 prototyped | Real users need less effort |
| Internal tests establish S1 retrieves the accepted criterion in all defined fixtures | S1 supported or verified **only** against a predeclared technical criterion matching those fixtures | P3's real-world usefulness or G1 verified |
| Peer says “looks cool” in rehearsal | Communication received reaction; preserve quote as reported | Target user completed a task |
| P01 confirms meaning of a real draft, but required many interventions | P2 supported narrowly; P1 effort criterion remains open/prototyped | G1 verified or lower effort |
| P02 actually repeats the task without help and recorded baseline/task metrics meet criterion | Supports G1 for those tested participants and tasks; manager determines whether scoped criterion is met | All writers or long-term retention |

## Example node patch proposal

Before: F1.stage = `framed`, criterion = “user confirms brief captures intended meaning and can continue.”

After: F1.stage = `prototyped`, context notes actual artifact v1 and internal fixture checks, evidenceIds includes E-24. Rationale: internal artifact exists; no human confirmation yet. Do not change criterion to “API returns a string” merely to mark the node green.

Later: P02 struggled because questions repeated information already in the rant. Add contradictory observation ID to P1, revise candidate approach or narrow confidence. If P1 had previously been verified for a specific sample, preserve that history and explicitly reopen/narrow scope when new evidence challenges it. A failed question strategy is not proof that clarification is unnecessary.
