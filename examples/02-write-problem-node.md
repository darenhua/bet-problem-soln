# Writing nodes at the right abstraction

Use the following as style and granularity examples. Real nodes use the full schema and stable IDs. Each criterion tests the problem at its own level; these are candidate criteria, not results.

| Kind / ID | Good problem | Rationale | Candidate solution | Criterion / scope |
|---|---|---|---|---|
| Goal G1 | People with meaningful ideas expend excessive effort making them understandable without losing intent. | Better communication lets ideas become useful to others. | A feedback-aware writing workflow. | Target participants complete a real writing task with faithful meaning and lower effort than baseline; initial pilot scope. |
| Subproblem P1 | A raw rant contains unstated intent; asking too many questions creates new effort. | Intent fidelity depends on clarification, but clarification costs time and attention. | Ask only consequential questions. | Representative users confirm the brief captures their intended claim and do not need excessive clarification. |
| Flow F1 | A user cannot reliably turn an unstructured rant into an intent brief they can inspect and correct. | An explicit brief helps downstream drafting. | Rant → focused questions → editable brief. | Given a real rant, user can confirm or correct the brief and continue. |
| System S1 | Useful accepted feedback can disappear between writing iterations. | Reuse is needed for the learning hypothesis. | Store versioned accepted criteria and retrieve them on the next draft. | Given accepted criteria, subsequent draft/review receives the intended criteria without losing previous versions. |
| Component C1 | The system needs a bounded way to assess whether a draft satisfies a criterion. | A feedback loop needs inspectable comparison. | Candidate: a criterion evaluator, mechanism undecided. | For agreed fixtures, evaluator returns an attributable assessment consistent with the fixture's expected criterion behavior. |

## Full representative node

<!-- schema: ProblemNode -->
```json
{
  "id":"P1","parentId":"G1","kind":"subproblem",
  "title":"Clarify intent with low effort",
  "problem":"Raw thinking omits consequential intent; excessive questioning can itself become a burden.",
  "rationale":"Writing must preserve meaning without requiring the user to organize every thought first.",
  "context":"The user wants natural rants and conversation; which questions matter is unknown. BEH and CAP are not yet defined.",
  "candidateSolution":"Explore asking only questions whose answers would materially change the draft.",
  "dependsOnIds":[],
  "criterion":"On representative real rants, target users confirm the resulting brief preserves intent and can proceed without burdensome clarification.",
  "verificationScope":"Initial target-user pilot; threshold and measurement method to be specified in a bet.",
  "stage":"framed","evidenceIds":[]
}
```

## Correction of overdecomposition

“Implement input textarea”, “create API route”, and “add spinner” are generally ticket-level implementation tasks, not durable problem nodes. If loading state is a demonstrated user problem, a node about legible progress may be warranted. Preserve the distinction between a requirement and the file/function implementing it.
