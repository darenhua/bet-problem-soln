---
name: explore-bet
description: Explore the experiment holistically through prototypes, rants and peer feedback before specification.
---

## Work backward
Begin with who, desired change, understanding/feeling, meaningful ask and evidence; revise the technical flow accordingly. Recruit early instead of waiting for a perfect implementation.

## Prototype
Explore the cheapest artifacts that resolve the most important uncertainties; create independent output bets when a hypothesis merits its own loop. Do not turn every edit into a bet.

## Review
Submit a `prototype_review` report per artifact version with reaction, concrete discovery and next change; distinguish internal rehearsal from target-user evidence. Preserve discarded prototypes as learning.

## Reconcile
While the bet is still a pending proposal, submit a revised `bet_proposal` with the same bet ID, naming the report it replaces in `reason`, or a `context` report naming the change, and never a `plan_patch`; once the bet is committed, submit `plan_patch` reports on the current planVersion. Submit `context` reports for discoveries that affect tree nodes, with source references, and flag stale plans rather than overwriting another session; then read the new canonical state with `bin/org read`.

## Examples
Read [the worked example](../../../examples/07-explore-bet.md) when this task matches; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
