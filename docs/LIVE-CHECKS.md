# Live checks that need you (docs/COVERAGE.md U1, U2, U6, U7)

Everything else is automated or already checked live (docs/SPIKE.md). These four checks need your sessions and a
Linear ticket you approve for testing. Use a scratch workspace so the real `.organizer/` stays empty until you seed it.

## Setup (once, about 2 minutes)

```sh
cd <repo>                                   # this folder
W=/tmp/org-live && rm -rf $W && bin/org init --workspace $W
bin/org serve --workspace $W --port 4471    # keep running in its own terminal
```

Prepare a bet with one deliverable that links your test ticket, in a third terminal:
```sh
bin/org attach tree-manager --session setup --workspace $W
bin/org apply - --session setup --workspace $W <<'EOF'
{"expectedRevision":0,"requestId":"live-setup","commands":[
 {"type":"node.put","reason":"live check","sourceIds":[],"value":{"id":"G1","parentId":null,"kind":"goal","title":"Live check","problem":"-","rationale":"-","context":"-","candidateSolution":"-","dependsOnIds":[],"criterion":"-","verificationScope":"-","stage":"open","evidenceIds":[]}},
 {"type":"bet.put","reason":"live check","sourceIds":[],"value":{"id":"B-LIVE","kind":"output","rootId":"G1","targetNodeId":"G1","scopeNodeIds":["G1"],"title":"Live check","hypothesis":"-","outputGoal":"-","supportsDeliverableId":null,"protocol":{"task":"-","baseline":"-","successCriterion":"-","questions":[],"metrics":[]},"dueAt":null,"phase":"execute","planVersion":1,"startSeq":0,"nextAction":"-","review":null}},
 {"type":"deliverable.put","reason":"live check","sourceIds":[],"value":{"id":"D-LIVE","betId":"B-LIVE","spec":{"kind":"artifact","desiredOutput":"-","approach":"-","format":"-"},"acceptance":["-"],"status":"specified","tickets":[{"id":"<TICKET>","url":"<TICKET URL>","title":"<title>","nodeIds":["G1"]}],"selectedArtifactIds":[],"readyEvidenceIds":[]}}
]}
EOF
```
If the reducer refuses a field, it names it. Fix that field and rerun.

Open two Claude Code sessions, each in its own terminal, both in `<repo>`:
- **Session A, tree manager:** `claude --plugin-dir plugin`, then `/org-attach tree-manager --workspace /tmp/org-live --force`
- **Session B, execution:** `claude --plugin-dir plugin`, then `/org-attach execution B-LIVE D-LIVE --workspace /tmp/org-live`

If Bash commands fail in a session with a seccomp / `apply-seccomp` error, run `/sandbox` there and allow it.

## U2: a Bash `org submit` wakes the manager

In session B, ask: "Write a context report `{"kind":"context","text":"live U2","refs":[]}` to a file and submit it
with `bin/org submit <file> --workspace /tmp/org-live`."
- **Pass:** session A receives "Organizer report E-… persisted (bet B-LIVE, deliverable D-LIVE, kind context). …".

## U1: a live status change persists a ticket_state report and wakes the manager

In session B, ask: "Move <TICKET> to In Progress with the Linear MCP."
- **Pass, all four:**
  1. Session B's tool result ends with a request for a work report.
  2. `bin/org pending --workspace /tmp/org-live` lists a `ticket_state` report whose `before`/`after` match Linear.
  3. Session A is woken.
  4. The page at http://127.0.0.1:4471 shows the new status on D-LIVE before any reconcile.

## U7: re-saving the current state adds no history entry

In session B, ask: "Set <TICKET> to In Progress again (it already is)."
- **Pass:** no new `ticket_state` report. Then ask session B to call `get_issue` with `stateHistory` and confirm that the history did not grow.
- **Fail:** if a new history entry appeared, the mod's guard rests on a false assumption. Report it and see plugin/README.md "Known limits".

## U6: `/org-sync` sees a change made outside Claude Code

1. In Linear's web UI, move <TICKET> to Done.
2. In session B, run `/org-sync`.
- **Pass:** a `ticket_state` report In Progress → Done appears in `bin/org pending`, and session A is woken.

## Afterwards

- Cancel or delete the test ticket, as you prefer.
- Stop the server.
- Run `rm -rf /tmp/org-live`.
- Mark U1, U2, U6 and U7 in docs/COVERAGE.md with the date and what you saw.
