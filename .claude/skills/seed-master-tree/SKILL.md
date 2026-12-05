---
name: seed-master-tree
description: Turn a project rant into a coherent master problem tree without inventing intent.
---

## Intent
Intent comes only from the user's own words: the rant, each correction and, when they say "read my codebase at <path>", their own messages from that repo's Claude Code sessions (the start prompt names the helper that lists them), each quoted in a `context` report with its file:line, while the code and Claude's replies only show what exists. Preserve the user's goal, vocabulary, known constraints and explicit unknowns, and ask only about ambiguity that changes the decomposition.

## Decompose
Follow the user's own rant with the fewest meaningful constituent problems needed to explain the whole vision, adding a flow or system only where the rant needs one, not under every bullet; keep future branches if the user cares about them. Use write-problem-node for each node and reuse existing IDs when seeding an existing tree.

## Scope
Identify a narrow path plus necessary siblings that could deliver a useful result soon; the slice lives only in the read-back, because no node field holds it. Do not confuse the selected slice with the full master plan.

## Publish
Submit the rant as a `context` report first so it has a source ID, then propose the outline and its story and read it back; in each correction round submit the user's correction as a `context` report and write a new full batch of `node.put` commands on the current revision with a fresh requestId, citing the rant and every correction in `sourceIds` and acking every report it handled, until the user accepts it and you `bin/org apply` it. The criterion decides the stage: framed when the user states or plainly implies the problem and how they would judge it (an unknown mechanism goes in `candidateSolution`), open when the criterion is unknown (write it as "Unknown: …"); no new node goes past framed without real evidence.

## Examples
Read [the worked example](../../../examples/01-seed-master-tree.md) when this task matches, including its codebase read; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
