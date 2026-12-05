# Worked examples for the organizer skills

All examples describe a fictional writing-agent hackathon campaign. They illustrate the *organizer*, not writing-agent requirements or actual experiments. IDs are short fixture IDs, not actual tickets or customer identities. Numbers are intentionally fictional. In real runs use stable generated IDs and actual sources. BEH, CAP and Jev remain undefined until the user explains them. Each example is linked from its corresponding SKILL.md; do not load all ten into every agent turn.

**Warning: every fact in these examples is fictional and must never be copied.** That includes plan versions, stages, evidence, IDs such as RUN-1 and E-51, and question wording. Read the real workspace with `bin/org read` instead.

1. [Seed master tree](01-seed-master-tree.md)
2. [Write problem node](02-write-problem-node.md)
3. [Reconcile reports and user correction](03-reconcile-tree.md)
4. [Verify node stages](04-verify-node.md)
5. [Narrate tree and weekly diff](05-narrate-tree.md)
6. [Shape concurrent bets](06-shape-bet.md)
7. [Explore and revise the bet](07-explore-bet.md)
8. [Specify and link tickets](08-specify-deliverables.md)
9. [Fill authoritative results](09-fill-results.md)
10. [Review and prepare next-bet context](10-review-bet.md)

Use the [initial fixture JSON](seed-state.json) only in an isolated test workspace. It contains a minimal framed tree plus concurrent bets; it intentionally has no real participant evidence or completed ticket. Role subagents should be able to produce equivalent *semantics* from the raw rant, not mechanically memorize example IDs or phrasing.

Every JSON block is a contract object from `src/core/types.ts`, labeled on the line before it with `<!-- schema: Report | ApplyBatch | ProblemNode … -->`; `test/examples.test.ts` parses each one, and replays blocks that also carry `as: <role>[:bet[:deliverable]]` through the reducer on `seed-state.json`. An `ApplyBatch` is the file `bin/org apply` takes: an ApplyRequest without `actor`.
