# Results sheet — authoritative evidence, not a success story

**Entire example is fictional.** Assume B-SAT planVersion 2 was frozen as RUN-1 with prototype v2 and demo v2. Participant P01 brought a real writing idea, relevant to target audience. Q1/Q2/Q3 and M1/M2/M3 are the stable question/metric IDs in the frozen plan; M1 = minutes, M2 = clarification turns, M3 = participant fidelity rating 1–5. There was no comparable timed baseline. The operator consented to recording deidentified notes.

## Freeze before exposure

The bet manager published B-SAT's empty results sheet before the bet left explore (its `resultsSheetUrl`, example 08): one blank row per Q1–Q3 and M1–M3. The reviewer opens it to see what was meant to be collected; the sheet never replaces the `results` report below.

Before the session the reviewer (or bet manager) asks for a frozen run with `bin/org submit run-request.json`; here that report is fixture `E-50`.

<!-- schema: Report -->
```json
{"kind":"run_request","mode":"external","participant":"P01","context":"Peer with a real community-event writing idea; operator guides the review step.","expectedPlanVersion":2,"occurredAt":"2026-12-05T11:00:00-08:00"}
```

The tree manager freezes it and acks the request in one batch. The new run entry ID is what every result cites (fixture `RUN-1`).

<!-- schema: ApplyBatch -->
```json
{"expectedRevision":40,"requestId":"freeze-B-SAT-v2-P01","commands":[
  {"type":"run.freeze","betId":"B-SAT","expectedPlanVersion":2,"mode":"external","participant":"P01","context":"Peer with a real community-event writing idea; operator guides the review step.","occurredAt":"2026-12-05T11:00:00-08:00"},
  {"type":"ack","reportId":"E-50","disposition":"applied","summary":"Froze B-SAT plan v2 with its selected artifacts as the run for P01."}
]}
```

## Raw post-session rant

“They had a real idea about a community event. The first draft missed the audience; after they corrected that, they said the revised version felt much closer to what they meant. I had to guide them through the review and they answered four clarification turns, and I think a couple were redundant. We didn't time their usual method or the prototype. They rated the new draft 4 out of 5 when I asked, but we didn't rate the normal assistant. The revision button froze once, I refreshed. They asked if they could reuse their feedback on another piece. I asked them to try another writing task; they said yes, haven't actually tried it. I forgot to ask what would prevent them using it again. I think we can improve question selection.”

## Reviewer asks

- “Did they independently finish the task or did you operate parts?” — Operator guided review; participant supplied content and accepted revised draft. (Do not call this independent use.)
- “Did you measure time or baseline fidelity?” — No. Keep both null; do not infer savings.
- “Was the audience correction their exact quote?” — Operator paraphrase, not transcript. Use `participant_said` with paraphrase note.

## Good structured output (table is a rendering of observations)

| Entry / kind | Observation | Provenance / limitation |
|---|---|---|
| E-51 outcome | Participant completed draft revision with guidance; said revised writing was closer to intended meaning | observed task + separate participant feedback; not independent use |
| E-52 other | Four clarification turns; operator thought two redundant; user independently indicated none explicitly | observed count; redundancy is operator interpretation |
| E-53 metric M1 | value=null, baselineValue=null | unknown; elapsed time not measured |
| E-54 metric M2 | value=4, baselineValue=null | counted turns, no comparable baseline |
| E-56 metric M3 | value=4, baselineValue=null | participant rating; normal assistant not rated |
| E-57 bug | Revision button froze once; refresh recovered; reproduction not known | observed, consequence: interrupted flow |
| E-58 other | Participant asked if feedback could be reused for another piece | observed; a new question, not in the frozen protocol, so `other`; not proof of actual delight or reuse |
| E-59 question Q1 | Revised draft closer to intended audience/meaning (paraphrase) | participant_said |
| E-60 question Q2 | null; not directly asked | unknown; operator's judgment is not participant's answer |
| E-61 question Q3 | null; forgotten | unknown |
| E-55 CTA | accepted; said yes to another task, hasn't tried it | participant_said; no completed action |

## Example report shape

<!-- schema: Report -->
```json
{
  "kind":"results","runId":"RUN-1",
  "rawNotes":"Participant accepted revised draft with guidance. No time or baseline rating measured; see original operator notes.",
  "observations":[
    {"value":{"kind":"metric","metricId":"M1","value":null,"baselineValue":null,"note":"Not timed."},"provenance":"unknown","sourceExcerpt":"We didn't time their usual method or the prototype.","refs":[]},
    {"value":{"kind":"question","questionId":"Q3","answer":null},"provenance":"unknown","sourceExcerpt":"I forgot to ask what would prevent them using it again.","refs":[]},
    {"value":{"kind":"cta","response":"accepted","text":"Agreed to try another task; no reuse yet."},"provenance":"participant_said","sourceExcerpt":"They said yes, haven't actually tried it.","refs":[]}
  ]
}
```

The manager materializes each observation as its own entry and acks the results report (here fixture `E-62`) in the same batch; one of the eleven `entry.add` commands is shown.

<!-- schema: ApplyBatch -->
```json
{"expectedRevision":42,"requestId":"results-E62","commands":[
  {"type":"entry.add","scope":{"rootId":"G1","betId":"B-SAT"},
   "data":{"kind":"observation","runId":"RUN-1","value":{"kind":"metric","metricId":"M1","value":null,"baselineValue":null,"note":"Not timed."},"provenance":"unknown","sourceExcerpt":"We didn't time their usual method or the prototype.","refs":[]}},
  {"type":"ack","reportId":"E-62","disposition":"recorded","summary":"Eleven observations recorded for RUN-1; no verdict yet."}
]}
```

The actual report includes **all** observations and full raw notes, not just these three illustrative items. The manager assigns persistent entry IDs. No external source text is invented; preserve deidentified original wording and distinguish paraphrase. A later discovered timing record may supersede the null metric with an attributed source, not silently edit history. The reviewer does not issue a verdict until the results report is persisted. If the tree manager has not yet turned it into observations, the review cites the results report (`E-62`) and `RUN-1` as evidence and does not wait.
