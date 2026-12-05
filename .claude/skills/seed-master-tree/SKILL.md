---
name: seed-master-tree
description: Turn a project rant into a coherent master problem tree without inventing intent.
---

## Intent
Read the full rant and preserve the user’s goal, vocabulary, known constraints and explicit unknowns. Ask only about ambiguity that changes the decomposition.

## Decompose
Create the fewest meaningful constituent problems needed to explain the whole vision; keep future branches if the user cares about them. Use write-problem-node for each node and reuse existing IDs when seeding an existing tree.

## Scope
Identify a narrow path plus necessary siblings that could deliver a useful result soon. Do not confuse the selected slice with the full master plan.

## Publish
Propose the outline and its story for user review; commit accepted nodes atomically through the CLI as the tree manager. New nodes remain open or framed unless real evidence supports a later stage.

## Examples
Read [the worked example](../../../examples/01-seed-master-tree.md) when this task matches; consult [the contract](../../../SPEC.md#3-domain-model--four-entities-shared-everywhere) for exact fields.
