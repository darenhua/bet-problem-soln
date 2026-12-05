---
name: review-bet
description: Evaluate an outcome or output bet, recommend tree advancement and prepare next-bet context.
---

## Evaluate
Judge the original hypothesis against the frozen criteria, the bet's results sheet (`resultsSheetUrl`) and actual evidence; report supported, rejected or inconclusive with limitations, and cite this bet's own persisted observations, runs, results or (for an output bet) artifacts and artifact reviews for any supported or rejected verdict, never another bet's evidence or a review report. Work reports, ticket states and deliverable status tell what was built, not whether it worked; an artifact check is not a human outcome and a stated intention is not behavior.

## Update
The Review schema has no field for tree changes, so put them in `limitations` after the label "Recommended tree changes:" with exact IDs: what was implemented (from work reports, ticket states and deliverable status), the narrowly scoped node a supported verdict advances, and for a rejected verdict the failed candidate solution while the problem stays open. Preserve other bets and do not mark a parent verified merely because its child advanced.

## Advance
Identify what uncertainty matters now and whether to iterate the same bet (reopened, if closed), narrow it or climb to a larger node. Only advance when evidence justifies it; failed experiments still contribute.

## Handoff
Write a concise `nextBetContext` with root and node IDs, the previous bet and run IDs, the strongest evidence, a refined hypothesis (rejected or inconclusive) or the next node to climb to (supported), the remaining question and known opportunities, so a fresh bet manager can shape a new bet with one-liner deliverables. Submit it in a `review` report citing persisted observation IDs, or the results report ID and the run ID when the tree manager has not yet turned the results into observations, without waiting; do not launch a new session or create a bet.

## Examples
Read [the worked example](../../../examples/10-review-bet.md) when this task matches; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
