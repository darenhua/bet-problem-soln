---
name: shape-bet
description: Converse toward a narrow falsifiable output or human-outcome bet.
---

## Opportunity
Read the tree, active bets and prior handoff; ask what people, resources and time are actually available. Do not assume a fixed weekly cadence or one active bet.

## Claim
Name the desired human outcome or artifact improvement and a specific hypothesis distinct from the solution. Establish an observable success criterion and baseline where feasible; write an unset one as "Not set by the user; open" rather than inventing it.

## Scope
Select the smallest relevant target and prerequisite nodes, including siblings as needed; leave out a child component whose mechanism the user says is undefined unless the protocol needs it. Allow parallel output bets and avoid redundant tests.

## Design
For an outcome seed exactly four rows, one each of person, communication, flow and cta (the reducer rejects an outcome bet missing any); for an output seed one artifact row and optional supported deliverable. Draft task, questions, metrics and uncertainties without treating the plan as tested; question and metric IDs need only be unique within this bet's protocol, and a bet prefix such as CRIT-Q1 helps readability.

## Publish
Agree a stable bet ID, bind with `/org-attach bet-manager <bet-id>`, and submit a `bet_proposal` report with `bin/org submit`; the bet stays a pending report until the tree manager commits it, so check that it is listed by `bin/org pending`, not that it is committed. Keep the bet exploring while meaningful uncertainties remain.

## Examples
Read [the worked example](../../../examples/06-shape-bet.md) when this task matches; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
