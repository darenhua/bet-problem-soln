---
name: shape-bet
description: Converse toward a narrow falsifiable output or human-outcome bet.
---

## Opportunity
Read the tree, active and proposed bets and any prior handoff; ask what people, resources and time are actually available. Do not assume a fixed weekly cadence or one active bet.

## Claim
Start vague: name the desired human outcome or artifact improvement and a one-line hypothesis distinct from the solution, which exploration will sharpen or invalidate. Write an unset success criterion or baseline as "Not set by the user; open" rather than inventing it.

## Scope
Select the smallest relevant target and prerequisite nodes, including siblings as needed; leave out a child component whose mechanism the user says is undefined unless the protocol needs it. Allow parallel output bets and avoid redundant tests.

## Design
For an outcome give exactly four rows, one each of person, communication, flow and cta (the reducer rejects an outcome bet missing any); for an output one artifact row and an optional supported deliverable. Each row is a one-liner `title` of what the experiment needs from it, status `exploring`, with its spec fields and the protocol left empty until exploration fills them.

## Publish
Agree a stable bet ID that no committed or proposed bet uses, have the user type `/org-attach bet-manager <bet-id>`, and submit a `bet_proposal` report with `bin/org submit`, which refuses a proposal the tree manager could never commit. It shows on the page as proposed until the tree manager commits it, so check that `bin/org pending` lists it, not that it is committed.

## Examples
Read [the worked example](../../../examples/06-shape-bet.md) when this task matches; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
