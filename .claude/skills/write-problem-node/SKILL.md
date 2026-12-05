---
name: write-problem-node
description: Write a compact, self-contained problem node at the right level of abstraction.
---

## Common contract
Write `title`, `problem`, `rationale`, `context`, `candidateSolution`, `criterion`, `verificationScope` and `dependsOnIds` separately, so a node is understandable without reading the entire conversation. In a batch, `sourceIds` names the reports a change came from, and `evidenceIds` holds strong evidence only: artifacts, artifact reviews, runs, observations, and results, review or prototype review reports.

## Goal
State the desired change in the world or for a human, not a feature inventory. Its criterion measures that change.

## Subproblem
Name a distinct human obstacle whose resolution helps its parent; put an undefined user term, such as BEH or CAP, in `context` as a quote and never frame the branch around the term. Separate the underlying problem from a candidate approach.

## Flow
State an observable interaction from input to output and the person or actor who needs it. Verify successful completion of the interaction, not existence of screens.

## System
Describe an internal capability required by a flow or other system, including its boundary and contract; a named mechanism that is a solution rather than a defined capability, such as "RL on eval", goes in the parent's `candidateSolution`, not in its own node. Verify behavior on representative inputs.

## Component
Describe one bounded technical responsibility and its expected behavior; do not enumerate implementation files or solution mechanisms as problems. Verify its contract with focused checks.

## Evidence
Preserve stable IDs (a root never moves and a non-root never becomes a root), keep context concise, and cite only existing evidence entries from the same root. Leave undefined domain terms and unsupported claims unresolved.

## Examples
Read [the worked example](../../../examples/02-write-problem-node.md) when this task matches; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
