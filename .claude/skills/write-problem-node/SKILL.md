---
name: write-problem-node
description: Write a compact, self-contained problem node at the right level of abstraction.
---

## Common contract
Write title, obstacle, rationale, present context, provisional solution, criterion, scope and prerequisites separately. Keep a node understandable without reading the entire conversation.

## Goal
State the desired change in the world or for a human, not a feature inventory. Its criterion measures that change.

## Subproblem
Name a distinct obstacle whose resolution helps its parent. Separate the underlying problem from a candidate approach.

## Flow
State an observable interaction from input to output and the person or actor who needs it. Verify successful completion of the interaction, not existence of screens.

## System
Describe an internal capability required by a flow or other system, including its boundary and contract. Verify behavior on representative inputs.

## Component
Describe one bounded technical responsibility and its expected behavior; do not enumerate implementation files as problems. Verify its contract with focused checks.

## Evidence
Preserve stable IDs (a root never moves and a non-root never becomes a root), keep context concise, and cite only existing evidence entries from the same root. Leave undefined domain terms and unsupported claims unresolved.

## Examples
Read [the worked example](../../../examples/02-write-problem-node.md) when this task matches; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
