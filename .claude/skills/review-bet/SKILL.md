---
name: review-bet
description: Evaluate an outcome or output bet, recommend tree advancement and prepare next-bet context.
---

## Evaluate
Judge the hypothesis against the frozen criteria, the results sheet (`resultsSheetUrl`) and actual evidence, and back a supported or rejected verdict with this bet's own observations, runs, results or (output bet) artifacts and artifact reviews, never another bet's evidence or a review report. Work reports, ticket states and deliverable status tell what was built, not whether it worked; an artifact check is not a human outcome and a stated intention is not behavior.

## Update
Put tree changes in `limitations` after the label "Recommended tree changes:" with exact IDs: what was implemented, the narrow node a supported verdict advances, or for a rejected verdict the failed candidate while the problem stays open. Preserve other bets and do not mark a parent verified merely because its child advanced.

## Advance
Identify what uncertainty matters now and whether to iterate the same bet (reopened, if closed), narrow it or climb to a larger node. Only advance when evidence justifies it; failed experiments still contribute.

## Handoff
Write a concise `nextBetContext` with IDs, the strongest evidence, a refined hypothesis (rejected or inconclusive) or the node to climb to (supported), the remaining question and known opportunities. Submit it in a `review` report citing persisted observation IDs, or the results report and run IDs if they are not yet materialized, without waiting; do not launch a new session or create a bet.

## Examples
Read [the worked example](../../../examples/10-review-bet.md) when this task matches; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
