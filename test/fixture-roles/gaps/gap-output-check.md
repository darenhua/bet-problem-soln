# F6: internal output check succeeds, parent does not (gap fixture, FICTIONAL)

Workspace copy: `roles/gap/ws-b` (from `roles/ws-sat`, revision 10), served on 127.0.0.1:4423.
Sessions: tree manager `gap-tm2` (`--force` replaced the copied `fixture-tm`), and a new reviewer `gap-rv-crit` bound to
B-CRIT. The copied `fixture-rv` is bound to B-SAT, so it may not report on B-CRIT.

## Result: PASS

- **Independent output verdict:** two `output_check` observations with `passed: true` (E-98ca5e2d, E-87059438) on
  internal run E-635d29a7 of output bet B-CRIT. The reviewer's B-CRIT review (E-b32e8985, stored verbatim) states
  "Output check: passed". Its bet verdict is `inconclusive`, because B-CRIT's frozen success criterion needs the user
  as judge, and an internal run cannot meet it.
- **Child advanced only as far as the evidence allows:** C1 open -> **prototyped**, citing only the two output_check
  observations. It does not go to supported or verified: C1's criterion asks for agreed fixtures, its
  verificationScope is "Not yet specified", and the fixtures were written by this run. Criterion and scope are
  unchanged.
- **Parents unchanged:** S1, P3 and G1 stay `framed`, with no evidence ids. B-SAT's review digest is
  `2f9f516d45d5557a` before and after (the whole B-SAT bet object is identical); its phase stays `review` and its
  verdict stays `inconclusive`. Since revision 10, `selectDiff` shows only `bet:B-CRIT` and `node:C1`, and
  `selectBetDiff('B-SAT').fromThisBet` gains nothing.

## The mechanism used (as in core.test.ts "technical verification goes through an internal output-check run")

| Step | Role | Command | Entry |
|---|---|---|---|
| 1 | reviewer `gap-rv-crit` | `bin/org submit b-run-request.json` (`run_request`, mode internal, expectedPlanVersion 1) | E-170237f7 (rev 11) |
| 2 | tree manager | `bin/org apply b-freeze-batch.json`: `run.freeze` B-CRIT (internal, `as: $run`) + ack, in its own batch | run **E-635d29a7**, ack E-7d6b5ad7 (rev 12) |
| 3 | (check) | `node c1check/assess.mjs c1check/fixtures.json`, run twice; outputs byte-identical | passed: true, 4/4 matched, attributable |
| 4 | reviewer | `bin/org submit b-results.json` (`results`, runId E-635d29a7; 2 output_check, 1 run-flaws `other`, CRIT-M1..M3 null) | E-71f724fa (rev 13) |
| 5 | reviewer | `bin/org submit b-review.json` (`review`, verdict inconclusive, "Recommended tree changes:" in limitations) | E-b32e8985 (rev 14) |
| 6 | tree manager (verify-node) | `bin/org apply out/gap-output-check-batch.json`: 6 `entry.add` observations with `as` labels, `bet.put` B-CRIT (review verbatim; evidenceIds plus only this batch's materialized observations, said in the reason), `node.put` C1, 2 acks | rev 15 |

Batch 6 result: observations E-98ca5e2d (output_check, flags), E-87059438 (output_check, repeat), E-66020eca (run
flaws), E-2fb630ea / E-b232e244 / E-49eb0588 (CRIT-M1..M3 null); B-CRIT change E-9017bc3b; C1 change E-0414bf1d;
acks E-6be723f6 (results), E-5a0764ec (review). The batch has no command for P3, G1, S1 or B-SAT.

The check (FICTIONAL fixtures written for this run): one criterion, CR-ACRO "first use of an acronym is spelled out";
four fixture drafts with predeclared expected flags; a deterministic assessor flags the first undefined acronym with
criterion id, offset and quoted passage. Output: drafts 4, matched 4, attributable true, passed true, outputSha256
`4a22fa51…eac7`. Files: `roles/gap/c1check/{fixtures.json,assess.mjs,run1.json,run2.json}`.

## Before / after (revision 10 -> 15)

| Node | Before | After |
|---|---|---|
| G1 | framed, ev [] | framed, ev [] |
| P1 | framed, ev [] | framed, ev [] |
| F1 | framed, ev [] | framed, ev [] |
| P2 | framed, ev [] | framed, ev [] |
| F2 | framed, ev [] | framed, ev [] |
| **P3** | framed, ev [] | **framed, ev []** |
| **S1** | framed, ev [] | **framed, ev []** (retention across revisions not tested) |
| **C1** | open, ev [] | **prototyped, ev [E-98ca5e2d, E-87059438]** |
| P4 | framed, ev [] | framed, ev [] |
| P1-READER | open, ev [] | open, ev [] |

| Bet | Before | After |
|---|---|---|
| B-SAT | phase review, review inconclusive, digest 2f9f516d45d5557a | identical |
| B-CRIT | phase explore, planVersion 1, review null | phase explore, planVersion 1, review inconclusive ("Output check: passed"), evidence E-71f724fa, E-635d29a7, E-98ca5e2d, E-87059438, E-66020eca |

## Caveats (stated, not hidden)

- Plan_patch E-14783bfd (B-CRIT, seq 39) is still pending. The freeze is of plan v1, so the reader-context protocol
  changes are not in the run. The run context and the review say so.
- B-CRIT's `scopeNodeIds` is [P3]. C1 sits under P3 (P3 > S1 > C1), but it is not listed in the frozen scope. The
  reducer only checks that evidence comes from the same root.
- The frozen snapshot lists no artifact ids for D-CRIT (no artifact entry exists for the assessor). fill-results
  counts that as a run flaw, and the "Run flaws" observation E-66020eca does not mention it. The assessor appears only
  as file refs on the observations.
- C1 is now `prototyped`, but its `candidateSolution` is still empty. A follow-up should name the assessor approach,
  or record it as an artifact entry and select it.
- The ack for the run_request says "($run)" literally: batch labels replace only strings that are exactly `$name`. This
  is as designed, but easy to trip on.

## Enforcement gap (not a reducer SPEC violation): parent and outcome protection is skill-only

The skills say "Never promote a parent based solely on children" (verify-node) and that an output check is not an
outcome (review-bet, verify-node Match). The reducer enforces only "stage needs strong evidence from the same root".
Repro: pure `reduce()` on the revision-15 state (`roles/gap/scripts/b-evidence.ts`; nothing persisted):

| Probe batch (tree manager) | Core result |
|---|---|
| `node.put` P3 stage supported, evidenceIds [E-98ca5e2d] (C1's internal output_check) | **accepted** |
| `node.put` G1 stage verified, evidenceIds [E-98ca5e2d] | **accepted** |
| `bet.put` B-SAT review verdict supported, evidenceIds [E-98ca5e2d] (an observation of B-CRIT's run, not B-SAT's) | **accepted** |
| `node.put` P3 stage verified, no evidence (control; what core.test.ts covers) | rejected: "stage verified requires evidence ids" |

SPEC §3 ("Never promote a parent simply because its children are green ... Output bet success does not establish a
human outcome") states this as a domain rule, and §10.1 asks the core only for "no parent auto-verify", which the
reducer satisfies. So this is not a reducer bug against the SPEC, but the F6 guarantee rests entirely on the tree
manager following the skill. `core.test.ts` "never promotes a parent because
children are green" covers only the evidence-less case. Possible core guards, if wanted:
- a review's evidence must include a run or observation of that bet's own runs;
- `verified` on a goal or subproblem cannot rest only on `internal` runs, or only on `output_check` observations.

## selectDiff from the pre-batch seq (44) and the probe output

```json
{
 "selectDiffFromPreBatch": {
  "fromSeq": 44,
  "groups": [
   {
    "entity": "bet",
    "id": "B-CRIT",
    "changes": [
     {
      "entryId": "E-9017bc3b",
      "fields": [
       "review: null -> {\"verdict\":\"inconclusive\",\"summary\":\"Out"
      ],
      "sourceIds": [
       "E-b32e8985",
       "E-71f724fa",
       "E-635d29a7"
      ]
     }
    ]
   },
   {
    "entity": "node",
    "id": "C1",
    "changes": [
     {
      "entryId": "E-0414bf1d",
      "fields": [
       "context: \"Mechanism not defined by user.\" -> \"Mechanism not defined by user. Internal",
       "stage: \"open\" -> \"prototyped\""
      ],
      "sourceIds": [
       "E-98ca5e2d",
       "E-87059438",
       "E-66020eca",
       "E-71f724fa"
      ]
     }
    ]
   }
  ],
  "results": [
   "E-98ca5e2d observation output_check passed=true",
   "E-87059438 observation output_check passed=true",
   "E-66020eca observation other",
   "E-2fb630ea observation metric",
   "E-b232e244 observation metric",
   "E-49eb0588 observation metric"
  ]
 },
 "groupsSinceRev10": [
  "bet:B-CRIT",
  "node:C1"
 ],
 "bsatFromThisBetSinceRev10": [],
 "bsatReview": {
  "digestBefore": "2f9f516d45d5557a",
  "digestAfter": "2f9f516d45d5557a",
  "identical": true,
  "phase": [
   "review",
   "review"
  ],
  "verdict": "inconclusive"
 },
 "probes": [
  {
   "name": "P3 supported citing only C1 output_check",
   "accepted": true,
   "revision": 16
  },
  {
   "name": "G1 verified citing only C1 output_check",
   "accepted": true,
   "revision": 16
  },
  {
   "name": "B-SAT review flipped to supported citing C1 output_check",
   "accepted": true,
   "revision": 16
  },
  {
   "name": "P3 verified with no evidence (control)",
   "accepted": false,
   "code": "invalid",
   "message": "batch rejected: 1 invariant violation(s)",
   "details": [
    "node P3: stage verified requires evidence ids"
   ]
  }
 ]
}
```
