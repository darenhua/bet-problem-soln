---
name: explore-bet
description: Explore the experiment holistically through prototypes, rants and peer feedback before specification.
---

## Work backward
Exploring finds out how the deliverables will let us run an experiment with real users that collects the results we want, to sharpen or invalidate the hypothesis. Begin with who, desired change, understanding/feeling, meaningful ask and evidence, and recruit early instead of waiting for a perfect implementation.

## Prototype
Read a prototype's code for what exists and the user's own turns in the Claude Code sessions that built it (`"type":"user"` lines of `~/.claude/projects/<session cwd>/*.jsonl` that are text, not a tool_result) for what they meant; Claude's replies show only what was built. Explore the cheapest artifacts that resolve the most important uncertainties, and open an output bet only when a hypothesis merits its own loop.

## Review
Submit a `prototype_review` report per artifact version with the code's shape, reaction, concrete discovery and next change, and a `context` report quoting the user's words with the transcript path in `refs`. Distinguish internal rehearsal from target-user evidence and preserve discarded prototypes as learning.

## Reconcile
Sharpen the one-liners from that intent: while the bet is a pending proposal resubmit a `bet_proposal` with the same bet ID naming the report it replaces in `reason`, and once committed submit a `plan_patch` on the current planVersion with full rows whose `title` is sharper. Quote discoveries that bear on tree nodes in `context` reports for the tree manager, flag stale plans rather than overwriting another session, then read the new canonical state with `bin/org read`.

## Examples
Read [the worked example](../../../examples/07-explore-bet.md) when this task matches; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
