---
name: reconcile-tree
description: Integrate incoming reports and user corrections into the canonical problem tree, bets and deliverables.
---

## Read
Run `bin/org pending` and `bin/org read` for unacked reports, relevant existing nodes, bets and source material. Work as the sole canonical tree manager.

## Classify
Separate factual changes, observations, proposed solutions, questions and user decisions. A ticket-state event only establishes workflow state.

## Reconcile
Enrich the closest existing nodes before creating new ones; split, merge, move or retire only when this improves the model. Preserve raw reports and unrelated bets, adopt artifacts explicitly by same-root entry ID, and reopen a closed bet (phase explore, execute or review) before changing its design or freezing another run; after a rejected or inconclusive review that does not close the bet, set phase `review` until the user chooses to iterate (explore or execute) or close.

## User corrections
Preserve the correction as a `context` report, restate the corrected intent and keep existing IDs where meanings survive; ask before materially changing the root or past verified scope. Never silently override a human correction with an older report.

## Commit
Apply the smallest coherent `bin/org apply` batch with `expectedRevision`, source IDs, reasons and one `ack` per processed report; use verify-node for stage changes. On a stale rejection reload, keep the new reports, rebase and retry once, and leave unresolved material visible.

## Examples
Read [the worked example](../../../examples/03-reconcile-tree.md) when this task matches; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
