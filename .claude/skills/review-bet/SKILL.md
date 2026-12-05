---
name: review-bet
description: Evaluate an outcome or output bet, recommend tree advancement and prepare next-bet context.
---

## Evaluate
Judge the original hypothesis against frozen criteria and actual evidence; report supported, rejected or inconclusive with limitations, and cite this bet's own persisted observations, runs, results or (for an output bet) artifacts and artifact reviews for any supported or rejected verdict; another bet's evidence or a review report never decides it. Distinguish a successful artifact check from a human outcome and a stated intention from behavior.

## Update
The Review schema has no field for tree changes, so put recommended node context and stage changes, with exact evidence IDs, in the review's `limitations` after the label "Recommended tree changes:"; record new or contradicted assumptions. Preserve other bets and do not mark a parent verified merely because its child advanced.

## Advance
Identify what uncertainty matters now and whether to iterate the same bet (reopened, if closed), narrow it or climb to a larger node. Only advance when evidence justifies it; failed experiments still contribute.

## Handoff
Write a concise `nextBetContext` with IDs, prior findings, remaining question, proposed scope and known opportunities. Submit it in a `review` report citing persisted observation IDs, or the results report ID and the run ID when the tree manager has not yet turned the results into observations, without waiting; do not launch a new session or create a bet.

## Examples
Read [the worked example](../../../examples/10-review-bet.md) when this task matches; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
