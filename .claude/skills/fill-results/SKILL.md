---
name: fill-results
description: Interview the user after a run and preserve tractable evidence with provenance.
---

## Anchor
Read the frozen run and protocol, including participant, exact artifact versions, baseline, prepared questions and CTA, and open the bet's empty results sheet (`resultsSheetUrl`) for what was meant to be collected; before exposure, ask for a freeze with a `run_request` report. Flag missing snapshot or deviations rather than inventing the test; if the run is already frozen but flawed (no artifact IDs, an undefined measure, a future `occurredAt`), do not refreeze it, record the flaws as an `other` observation labelled "Run flaws:" in the results, and recommend a new `run_request` on the next plan version.

## Interview
Ask what the participant actually did, said, needed help with and how they responded to the ask; clarify high-value missing observations only. Ask for measured values and sources, never estimate them from enthusiasm.

## Record
Keep raw notes and structured outcome, metrics, bugs, wow moments, question answers, CTA and unexpected observations, using only the frozen run's question and metric IDs and recording new questions as `other`; use null/unknown when missing, preserve contradictions, and when a source has no URI, such as a spoken remark, leave `refs` empty and state the source in `sourceExcerpt` rather than invent a URI. Label each provenance with a source excerpt: `observed` is what the operator or participant was seen doing or saying first-hand, `participant_said` is the participant's own words with any paraphrase marked, `measured` is a recorded value with its source, `self_review` is the team's check of its own artifact, `reported` is an account or interpretation someone gave, labelled with who gave it, and `unknown` is anything else.

## Publish
Submit one `results` report keyed to the run ID with the raw notes, then read the persisted observation IDs with `bin/org read`; if the tree manager has not yet turned the results into observations, cite the results report ID and the run ID as evidence and do not wait. Corrections supersede old observations by `supersedesId`, and the interpretation, a filled-in copy of the results sheet or any polished results artifact never substitutes for raw evidence.

## Examples
Read [the worked example](../../../examples/09-fill-results.md) when this task matches; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
