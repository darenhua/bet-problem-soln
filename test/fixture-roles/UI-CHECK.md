# MANUAL UI check, 2026-12-05 (headless system Chrome via playwright-core, HEAD 65cfe2f)

Workspace: a copy of the sat-bets fixture (`sat-bets/outputs/final-state.json`): revision 10, 4 bets, one
pending plan_patch (E-14783bfd) and one needs_followup report (E-8918c8a7). A subagent drove the check,
and the parent viewed the screenshots. The screenshots stayed in the session scratchpad and are not committed.

| Check (SPEC §7, COVERAGE 7.x and phase 04) | Result | Evidence |
|---|---|---|
| Pending reports show | pass | Top bar: "rev 10 · 1 pending · 1 need follow-up". The B-CRIT view lists "pending E-14783bfd: plan patch on v1 …" |
| Follow-ups show | pass | The B-SAT blockers list "needs follow-up: report E-8918c8a7 …" and "reported blocker (E-8918c8a7) …" |
| Every tree node is displayed (7.1, 04) | pass | All 10 nodes render under the right parent, including P1-READER under P1. Selecting a node shows its detail and bet links |
| Concurrent bets are selectable (7.2, 04) | pass | All 4 bets are listed under All and Active and each opens. Closed says "No closed bets." |
| Table, links, results and handoff (04) | pass | B-SAT shows its protocol, 4 deliverable rows, the run with 15 observations and provenance, and its review/handoff. B-CRIT shows D-CRIT with 3 acceptance items |
| Tree diff (§7.1, §2.1 step 8) | pass | "Latest tree diff: 8 changes to 8 items, 16 result entries under G1 …": P1-READER created, P1/P2/F1/F2 context before → after, B-SAT phase and review |
| Copy prompts (7.5, 7.7, 04) | pass | Every button was read back from `navigator.clipboard`, with the correct role, attach line, bet/node ids and absolute workspace path. The next-bet prompt carries "Handoff from bet B-SAT" |
| Stale and error indicator (§4.2 UI) | pass | Server killed → "error: Failed to fetch (showing last state)" within 1 s. Server frozen with SIGSTOP → "stale (showing last state)" after 5 s. It recovered after SIGCONT |
| Reload keeps canonical state, and a restart on another workspace at the same revision (7.6) | pass | The new data appeared about 0.5 s after the restart, with no page reload. The first request carried the old instance and got 200; later requests got 304 |
| Console | pass | No page errors. A `/favicon.ico` 404 was fixed afterwards with an empty icon link in index.html |

Found and fixed afterwards: a button's "Copied" status carried over to another bet's view (`BetView` now has `key={betId}`).

Not exercised:
- Execution and sync prompts: every deliverable in the fixture is still "exploring".


Empty workspace (7.8), checked separately (gaps/gap-empty-ui.md): **pass**. The page shows 0 nodes, bets or links, no console errors, and "No tree yet …" with one working copy button for the seed prompt, which carries the real absolute path. The 4 buttons all do something.

Rerun at HEAD 342e1de, after the prompt and orgBin changes: **pass**. Copied prompts name `bin/org` by absolute path and carry `/org-attach … --workspace <ws>` for a workspace outside the repo. The error indicator showed 1.0 s after the server stopped. A restart on another workspace reloaded in 0.5 s. Console errors appeared only while the server was stopped, with no favicon 404.
