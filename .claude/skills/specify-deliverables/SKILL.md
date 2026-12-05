---
name: specify-deliverables
description: Convert explored bet rows into concrete artifacts and real Linear tickets.
---

## Specify
Write an implementable specification and acceptance checks per ready row, including flow-to-node solution mapping. Specify independently when enough is known; unresolved rows stay exploratory.

## Tickets
After user authorization, create only necessary tickets with the Linear MCP `save_issue` tool (DREAM workspace) and keep the returned identifiers and URLs with related nodes. Read status back with `get_issue` and never invent an issue.

## Readiness
Distinguish ticket completion, accepted artifact and experiment readiness; adopt tested artifact versions by entry ID, and propose `ready` only with readiness evidence that is an artifact, review, run or observation, never ticket status or a work report. Point out the smallest blocker, especially missing participants.

## Communicate
Generate a disposable results-sheet draft and daily slide brief from the current plan and actual ticket status. Submit specs and ticket links as a `plan_patch` report, not direct tree edits.

## Examples
Read [the worked example](../../../examples/08-specify-deliverables.md) when this task matches; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
