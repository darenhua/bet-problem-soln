---
name: reconcile-tree
description: Integrate incoming reports and user corrections into the canonical problem tree, bets and deliverables.
---

## Read
Read the latest JSON, unacked reports, relevant existing nodes, bets and source material. Work as the sole canonical tree manager.

## Classify
Separate factual changes, observations, proposed solutions, questions and user decisions. A ticket-state event only establishes workflow state.

## Reconcile
Enrich the closest existing nodes before creating new ones; split, merge, move or retire only when this improves the model. Preserve raw reports and unrelated bets, and link adopted artifacts explicitly.

## User corrections
Restate the corrected intent and preserve existing IDs where meanings survive; ask before materially changing the root or past verified scope. Never silently override a human correction with an older report.

## Commit
Apply the smallest coherent batch with source IDs, reasons and report acknowledgements; use verify-node for stage changes. On conflict reload and rebase, and leave unresolved material visible.

## Examples
Read [the worked example](../../../examples/03-reconcile-tree.md) when this task matches; consult [the contract](../../../SPEC.md#3-domain-model--four-entities-shared-everywhere) for exact fields.
