---
name: verify-node
description: Advance, narrow or reopen a problem node using evidence appropriate to its criterion.
---

## Match
Compare the node’s criterion and verification scope with the actual tested version, population and evidence; a successful output test is not automatically proof of an outcome. Record what was implemented, from work reports, ticket states and deliverable status, in `context` or `candidateSolution` with those reports as `sourceIds`, never as `evidenceIds`.

## Stage
Set the highest defensible stage from open, framed, prototyped, supported or verified; open and framed need no evidence, but prototyped, supported, verified and invalidated must cite at least one artifact, artifact review, run, observation or results/review/prototype_review report from the same root, and ticket, work, context and plan reports are progress, never evidence. Verify a technical contract through an internal run with `output_check` observations, while human claims require relevant external evidence.

## Authority
Prefer actual observed and measured behavior for outcome claims and reproducible checks for technical claims. Preserve the distinction between participant statements, self-review, reported progress and AI interpretation, and store a review with bet.put in one batch with its stage changes, closing only that bet, in the reviewer's words verbatim; you may add only the evidence ids of observations materialized earlier in the same batch from the results report it is based on, and say so in the bet.put reason.

## Contradiction
Narrow or regress a claim when evidence warrants: a rejected verdict keeps the problem at its stage with the failed candidate solution recorded in `context`, and only evidence against the premise makes a node invalidated. Never promote a parent based solely on children or ticket completion.

## Examples
Read [the worked example](../../../examples/04-verify-node.md) when this task matches; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
