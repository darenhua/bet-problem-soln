# F10 check: gap-narrate.md against selectDiff (gap fixture, FICTIONAL)

## How it was produced

1. Copied `roles/ws-sat` (revision 10) to `roles/gap/ws-a`; no server.lock or server.json was present in the copy.
   Served it with `bin/org serve --port 4422`, then `bin/org attach tree-manager --session gap-tm --force`. The
   `--force` replaced the copied `fixture-tm` binding, which pointed at the original workspace path.
2. Unrelated edit: `bin/org submit` of context report **E-86a0b27c** (scope G1/P4), revision 11; then `bin/org apply`
   with requestId `gap-a-p4-context`, revision 12: a context-only `node.put` P4 citing E-86a0b27c, plus an ack. Change
   entry **E-5b0727cb** (seq 42), ack E-4c166801. Batch: `roles/gap/a-p4-batch.json`.
3. Wrote the draft `out/gap-narrate.md` from the change and observation entries in `bin/org read`.
4. `roles/gap/scripts/check-diff.ts` (tsx) imports `src/core/select.ts`, parses `bin/org read` with the `State`
   schema, runs `selectDiff(state, 'G1', max(0, B-SAT.startSeq - 1) = 0)` and `selectBetDiff(state, 'B-SAT')`, and
   classifies every `E-xxxxxxxx` id cited in the draft as a change, a result, a source of a change, or UNTRACED.
   Command: `cd organizer-v3 && node_modules/.bin/tsx <gap>/scripts/check-diff.ts <gap>/a-read.json out/gap-narrate.md <gap>/a-diff.json`.
   Full selectDiff output (with before/after values): `out/gap-narrate-selectdiff.json`.

## Result: PASS

| Check | Result |
|---|---|
| Ids cited in the draft | 32 |
| UNTRACED ids | **0** |
| Cited as change entries | E-06327e3d, E-6f042bcf, E-2163e0fc, E-67d24a01, E-f4eb442f, E-940a2f8a, E-fb970489, E-3269c596, E-5b0727cb (all 9 groups in the diff) |
| Cited as result entries | run E-1293c930 and all 15 observations, seq 9–23 (all 16 results in the diff) |
| Cited as sources of a change | E-4f160b4d, E-936d444a, E-90bf7c33, E-0b88cd5d, E-8918c8a7, E-4f9d683e, E-86a0b27c |
| P4 change E-5b0727cb in `selectBetDiff('B-SAT').fromThisBet` | **false**. The draft reports it under "Unrelated edit (not about B-SAT)" |
| P4 change counted as a result | false (it is a change entry; the results are only the run and its observations) |
| Nodes with a stage change in the window | none. The draft says "no stage moved"; P1-READER was created at `open` |
| Nodes with no change entry | G1, P3, S1, C1. The draft names exactly these as unchanged |
| B-CRIT / D-CRIT in B-SAT's `fromThisBet` | false. The draft calls B-CRIT "a new support bet, not a B-SAT result" |
| P1-READER, F1 in `fromThisBet` | true, through B-SAT's work report E-8918c8a7. The draft says they cite that report as progress and are not run results |

Content checks (by hand, claim against entry):
- Hypothesis and claim quoted from the run E-1293c930 snapshot; scope list matches `snapshot.scopeNodeIds`.
- 4 clarification turns = E-63b9a160 (M2 value 4, baselineValue null); 4/5 = E-90b7e876 (M3, participant_said);
  M1 null = E-01e07800; Q2/Q3 null = E-a212ff0a/E-9a9ac986; CTA accepted, not completed = E-bc708df7; bug =
  E-bf8b3c31; assisted, `taskSuccess` null = E-6e5defd9. Provenance labels in the draft (observed, participant said,
  operator reading, self-review) match each entry's `provenance`.
- B-SAT review verdict "inconclusive" and phase explore -> review = E-2163e0fc fields `phase`, `review`.
- The next-opportunity paragraph paraphrases the stored `review.nextBetContext` (in E-2163e0fc's `after`), and says
  that no bet was created.
- Nothing in the draft lacks an entry. The pending plan_patch E-14783bfd (B-CRIT, seq 39, unacked) is a report, not a
  change or result, so the draft leaves it out.

Notes:
- E-2163e0fc's reason says "No material field changed", but selectDiff lists `phase` and `review` as material
  (`MATERIAL_FIELDS.bet`). The earlier tree manager meant plan-material (`BET_MATERIAL`, which bumps planVersion). Two
  meanings of "material" sit side by side: one in reduce/types, one in select. It is a wording hazard for narration,
  not a code bug. The draft does not repeat the claim.
- B-SAT `startSeq` is 0 (seeded state), so "since startSeq" covers the whole log. `selectBetDiff` uses the same
  `fromSeq` 0.

## selectDiff output (compact: fields named, values in the full JSON file)

```json
{
 "selectDiff": {
  "rootId": "G1",
  "fromSeq": 0,
  "toSeq": null,
  "groups": [
   {
    "entity": "bet",
    "entityId": "B-CRIT",
    "title": "Turn one round of feedback into accepted, reusable criteria",
    "changes": [
     {
      "entryId": "E-06327e3d",
      "seq": 31,
      "created": true,
      "fields": [
       "hypothesis",
       "protocol",
       "phase"
      ],
      "reason": "Commit bet-manager proposal E-4f9d683e unchanged: output bet on P3 (feedback to accepted, reusable criteria), supporting D-FLOW. No evidence yet; phase explore.",
      "sourceIds": [
       "E-4f9d683e"
      ]
     }
    ]
   },
   {
    "entity": "deliverable",
    "entityId": "D-CRIT",
    "title": "artifact (B-CRIT)",
    "changes": [
     {
      "entryId": "E-6f042bcf",
      "seq": 32,
      "created": true,
      "fields": [
       "spec",
       "status"
      ],
      "reason": "Initial artifact deliverable of proposal E-4f9d683e (status exploring).",
      "sourceIds": [
       "E-4f9d683e"
      ]
     }
    ]
   },
   {
    "entity": "bet",
    "entityId": "B-SAT",
    "title": "Saturday writing-agent outcome",
    "changes": [
     {
      "entryId": "E-2163e0fc",
      "seq": 33,
      "created": false,
      "fields": [
       "phase",
       "review"
      ],
      "reason": "Store reviewer recommendation E-4f160b4d as B-SAT.review (inconclusive; text verbatim; evidenceIds extended with the observation entries materialized from E-936d444a). Phase review pending the user's iterate-or-close choice; not closed. No material field changed.",
      "sourceIds": [
       "E-4f160b4d",
       "E-936d444a",
       "E-1293c930",
       "E-6e5defd9",
       "E-63b9a160",
       "E-90b7e876",
       "E-f42737e7"
      ]
     }
    ]
   },
   {
    "entity": "node",
    "entityId": "P1-READER",
    "title": "Capture who the reader is and what they already know",
    "changes": [
     {
      "entryId": "E-67d24a01",
      "seq": 34,
      "created": true,
      "fields": [
       "title",
       "problem",
       "context",
       "stage",
       "criterion",
       "parentId"
      ],
      "reason": "User correction E-90bf7c33: missing reader context is intent, a child of P1, not part of P2. Dedupes the same discovery in E-0b88cd5d (bet manager) and E-8918c8a7 (work report) into one node.",
      "sourceIds": [
       "E-90bf7c33",
       "E-0b88cd5d",
       "E-8918c8a7"
      ]
     }
    ]
   },
   {
    "entity": "node",
    "entityId": "P1",
    "title": "Clarify intent with low effort",
    "changes": [
     {
      "entryId": "E-f4eb442f",
      "seq": 35,
      "created": false,
      "fields": [
       "context"
      ],
      "reason": "Context only: clarification burden from run E-1293c930 is unresolved; note the new child P1-READER (E-90bf7c33). No stage change.",
      "sourceIds": [
       "E-90bf7c33",
       "E-936d444a",
       "E-63b9a160",
       "E-a212ff0a"
      ]
     }
    ]
   },
   {
    "entity": "node",
    "entityId": "P2",
    "title": "Translate intent into purposeful writing",
    "changes": [
     {
      "entryId": "E-940a2f8a",
      "seq": 36,
      "created": false,
      "fields": [
       "context"
      ],
      "reason": "Context only: replace stale \"No user feedback yet\" with run E-1293c930 feedback; no evidence ids, no stage change.",
      "sourceIds": [
       "E-936d444a",
       "E-90bf7c33",
       "E-f42737e7",
       "E-90b7e876"
      ]
     }
    ]
   },
   {
    "entity": "node",
    "entityId": "F1",
    "title": "Turn rant into a usable intent brief",
    "changes": [
     {
      "entryId": "E-fb970489",
      "seq": 37,
      "created": false,
      "fields": [
       "context"
      ],
      "reason": "Context only: reported v1 prototype (progress, not evidence; artifact not found) and link to P1-READER. Stage stays framed.",
      "sourceIds": [
       "E-8918c8a7",
       "E-90bf7c33"
      ]
     }
    ]
   },
   {
    "entity": "node",
    "entityId": "F2",
    "title": "Draft, review, and revise",
    "changes": [
     {
      "entryId": "E-3269c596",
      "seq": 38,
      "created": false,
      "fields": [
       "context"
      ],
      "reason": "Context only: what run E-1293c930 showed about draft-review-revise, including the bug. No stage change per E-90bf7c33.",
      "sourceIds": [
       "E-936d444a",
       "E-90bf7c33",
       "E-6e5defd9",
       "E-bf8b3c31"
      ]
     }
    ]
   },
   {
    "entity": "node",
    "entityId": "P4",
    "title": "Improve writing using accumulated feedback",
    "changes": [
     {
      "entryId": "E-5b0727cb",
      "seq": 42,
      "created": false,
      "fields": [
       "context"
      ],
      "reason": "Context only: record user remark E-86a0b27c on how to approach P4 (manual transfer first). No stage, criterion, problem or solution change; no evidence ids; not related to B-SAT run E-1293c930 or its review.",
      "sourceIds": [
       "E-86a0b27c"
      ]
     }
    ]
   }
  ],
  "results": [
   {
    "id": "E-1293c930",
    "seq": 1,
    "kind": "run",
    "mode": "external"
   },
   {
    "id": "E-6e5defd9",
    "seq": 9,
    "kind": "observation",
    "value": "outcome",
    "provenance": "observed"
   },
   {
    "id": "E-2a465f4c",
    "seq": 10,
    "kind": "observation",
    "value": "other",
    "provenance": "reported"
   },
   {
    "id": "E-9e38df4c",
    "seq": 11,
    "kind": "observation",
    "value": "other",
    "provenance": "reported"
   },
   {
    "id": "E-01e07800",
    "seq": 12,
    "kind": "observation",
    "value": "metric",
    "provenance": "unknown"
   },
   {
    "id": "E-63b9a160",
    "seq": 13,
    "kind": "observation",
    "value": "metric",
    "provenance": "observed"
   },
   {
    "id": "E-90b7e876",
    "seq": 14,
    "kind": "observation",
    "value": "metric",
    "provenance": "participant_said"
   },
   {
    "id": "E-f42737e7",
    "seq": 15,
    "kind": "observation",
    "value": "question",
    "provenance": "participant_said"
   },
   {
    "id": "E-a212ff0a",
    "seq": 16,
    "kind": "observation",
    "value": "question",
    "provenance": "unknown"
   },
   {
    "id": "E-9a9ac986",
    "seq": 17,
    "kind": "observation",
    "value": "question",
    "provenance": "unknown"
   },
   {
    "id": "E-bc708df7",
    "seq": 18,
    "kind": "observation",
    "value": "cta",
    "provenance": "participant_said"
   },
   {
    "id": "E-bf8b3c31",
    "seq": 19,
    "kind": "observation",
    "value": "bug",
    "provenance": "observed"
   },
   {
    "id": "E-4664ecc6",
    "seq": 20,
    "kind": "observation",
    "value": "other",
    "provenance": "participant_said"
   },
   {
    "id": "E-85e8194d",
    "seq": 21,
    "kind": "observation",
    "value": "other",
    "provenance": "reported"
   },
   {
    "id": "E-cf93cf63",
    "seq": 22,
    "kind": "observation",
    "value": "other",
    "provenance": "reported"
   },
   {
    "id": "E-36ff8bd3",
    "seq": 23,
    "kind": "observation",
    "value": "other",
    "provenance": "self_review"
   }
  ]
 },
 "selectBetDiff": {
  "fromSeq": 0,
  "toSeq": null,
  "closed": false,
  "fromThisBet": [
   "E-2163e0fc",
   "E-67d24a01",
   "E-f4eb442f",
   "E-940a2f8a",
   "E-fb970489",
   "E-3269c596"
  ]
 }
}```

## Check output

```json
{
 "citedIds": [
  {
   "id": "E-1293c930",
   "as": "result"
  },
  {
   "id": "E-6e5defd9",
   "as": "result"
  },
  {
   "id": "E-36ff8bd3",
   "as": "result"
  },
  {
   "id": "E-2a465f4c",
   "as": "result"
  },
  {
   "id": "E-f42737e7",
   "as": "result"
  },
  {
   "id": "E-90b7e876",
   "as": "result"
  },
  {
   "id": "E-01e07800",
   "as": "result"
  },
  {
   "id": "E-63b9a160",
   "as": "result"
  },
  {
   "id": "E-a212ff0a",
   "as": "result"
  },
  {
   "id": "E-9a9ac986",
   "as": "result"
  },
  {
   "id": "E-bc708df7",
   "as": "result"
  },
  {
   "id": "E-bf8b3c31",
   "as": "result"
  },
  {
   "id": "E-4664ecc6",
   "as": "result"
  },
  {
   "id": "E-9e38df4c",
   "as": "result"
  },
  {
   "id": "E-cf93cf63",
   "as": "result"
  },
  {
   "id": "E-85e8194d",
   "as": "result"
  },
  {
   "id": "E-4f160b4d",
   "as": "source of a change"
  },
  {
   "id": "E-936d444a",
   "as": "source of a change"
  },
  {
   "id": "E-2163e0fc",
   "as": "change"
  },
  {
   "id": "E-f4eb442f",
   "as": "change"
  },
  {
   "id": "E-90bf7c33",
   "as": "source of a change"
  },
  {
   "id": "E-940a2f8a",
   "as": "change"
  },
  {
   "id": "E-3269c596",
   "as": "change"
  },
  {
   "id": "E-8918c8a7",
   "as": "source of a change"
  },
  {
   "id": "E-67d24a01",
   "as": "change"
  },
  {
   "id": "E-0b88cd5d",
   "as": "source of a change"
  },
  {
   "id": "E-fb970489",
   "as": "change"
  },
  {
   "id": "E-06327e3d",
   "as": "change"
  },
  {
   "id": "E-6f042bcf",
   "as": "change"
  },
  {
   "id": "E-4f9d683e",
   "as": "source of a change"
  },
  {
   "id": "E-5b0727cb",
   "as": "change"
  },
  {
   "id": "E-86a0b27c",
   "as": "source of a change"
  }
 ],
 "untraced": [],
 "p4ChangeIds": [
  "E-5b0727cb"
 ],
 "p4InBSatFromThisBet": false,
 "p4IsResult": false,
 "nodesWithStageChange": [],
 "untouchedNodes": [
  "G1",
  "P3",
  "S1",
  "C1"
 ],
 "stages": {
  "G1": "framed",
  "P1": "framed",
  "F1": "framed",
  "P2": "framed",
  "F2": "framed",
  "P3": "framed",
  "S1": "framed",
  "C1": "open",
  "P4": "framed",
  "P1-READER": "open"
 }
}```
