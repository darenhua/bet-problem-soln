#!/bin/sh
# Live checks U1, U2, U6, U7 (docs/COVERAGE.md), fully automated with headless Claude Code sessions and the real
# Linear MCP. It MOVES a real ticket, so it never runs by default: name a ticket approved for testing.
#
#   LIVE_TICKET=DRE-6 sh scripts/live-checks.sh
#
# The ticket ends in the state it started in. A scratch workspace and server are made and removed; the real
# .organizer/ is not touched. The manager binding is $MANAGER_SESSION (default: the calling Claude Code session,
# $CLAUDE_CODE_SESSION_ID): that session receives the wakes, which the script cannot see, so it prints what to expect.
set -eu
: "${LIVE_TICKET:?set LIVE_TICKET to a Linear ticket approved for testing}"
ROOT=$(cd "$(dirname "$0")/.." && pwd)
ORG="$ROOT/bin/org"
T="$LIVE_TICKET"
PORT=${LIVE_PORT:-4471}
W=$(mktemp -d "${TMPDIR:-/tmp}/org-live.XXXXXX")
OUT="$W/out"; mkdir -p "$OUT"
MANAGER=${MANAGER_SESSION:-${CLAUDE_CODE_SESSION_ID:-live-check-manager}}
LINEAR="mcp__claude_ai_Linear__save_issue,mcp__claude_ai_Linear__get_issue"
SERVER_PID=
cleanup() {
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null
  # bin/org may be a wrapper: also stop the server by the pid it recorded.
  [ -f "$W/ws/.organizer/server.json" ] && kill "$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["pid"])' "$W/ws/.organizer/server.json")" 2>/dev/null
  rm -rf "$W"
}
trap cleanup EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }
ok() { echo "pass: $*"; }

# Headless Claude: $1 = output name, $2 = prompt, rest = extra flags. Prints the result text.
ask() { name=$1; prompt=$2; shift 2
  (cd "$ROOT" && claude -p --output-format json "$@" -- "$prompt") > "$OUT/$name.json" 2> "$OUT/$name.err" || fail "$name: claude exited $?"
  python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("result",""))' "$OUT/$name.json"; }
# The last {...} object in a text, as JSON.
lastjson() { python3 -c 'import json,re,sys; t=sys.stdin.read(); m=re.findall(r"\{[^{}]*\}", t); print(json.dumps(json.loads(m[-1])) if m else sys.exit("no JSON in: "+t[:300]))'; }
issue() { ask "$1" "Call the Linear get_issue tool for $T with fields [\"title\",\"url\",\"status\",\"stateHistory\"]. Reply with only one line of JSON: {\"status\":<status name>,\"url\":<url>,\"title\":<title>,\"history\":<number of stateHistory entries>}" --allowedTools "$LINEAR" | lastjson; }
move() { ask "$1" "Use the Linear save_issue tool to set issue $T to state \"$2\" (id $T, state \"$2\"). Reply with only the new status name." --allowedTools "$LINEAR" >/dev/null; }
field() { python3 -c 'import json,sys; print(json.loads(sys.argv[1])[sys.argv[2]])' "$1" "$2"; }
pending() { "$ORG" pending --workspace "$W/ws"; }
count_kind() { pending | python3 -c 'import json,sys; print(sum(1 for e in json.load(sys.stdin) if e["data"]["payload"]["kind"]==sys.argv[1]))' "$1"; }
last_after() { pending | python3 -c 'import json,sys; p=[e for e in json.load(sys.stdin) if e["data"]["payload"]["kind"]=="ticket_state"]; print(p[-1]["data"]["payload"]["before"]["name"]+" -> "+p[-1]["data"]["payload"]["after"]["name"] if p else "")'; }
page_row() { node "$ROOT/scripts/page-ticket-status.mjs" "http://127.0.0.1:$PORT/" "Live check" "$T"; }

echo "== reading $T"
START=$(issue start); START_STATE=$(field "$START" status); H0=$(field "$START" history)
URL=$(field "$START" url); TITLE=$(field "$START" title)
echo "   $T is $START_STATE, $H0 history entries"
TARGET="In Progress"; [ "$START_STATE" = "In Progress" ] && TARGET="Todo"

echo "== scratch workspace $W/ws on port $PORT"
"$ORG" init --workspace "$W/ws" >/dev/null
"$ORG" serve --workspace "$W/ws" --port "$PORT" > "$OUT/server.log" 2>&1 & SERVER_PID=$!
i=0; until [ -f "$W/ws/.organizer/server.json" ]; do i=$((i+1)); [ $i -gt 50 ] && fail "server did not start"; sleep 0.2; done
"$ORG" attach tree-manager --session "$MANAGER" --workspace "$W/ws" >/dev/null
python3 - "$T" "$URL" "$TITLE" > "$OUT/setup.json" <<'PY'
import json, sys
t, url, title = sys.argv[1:]
node = {"id":"G1","parentId":None,"kind":"goal","title":"Live check","problem":"-","rationale":"-","context":"-","candidateSolution":"-","dependsOnIds":[],"criterion":"-","verificationScope":"-","stage":"open","evidenceIds":[]}
bet = {"id":"B-LIVE","kind":"output","rootId":"G1","targetNodeId":"G1","scopeNodeIds":["G1"],"title":"Live check","hypothesis":"-","outputGoal":"-","supportsDeliverableId":None,"protocol":{"task":"-","baseline":"-","successCriterion":"-","questions":[],"metrics":[]},"dueAt":None,"phase":"execute","planVersion":1,"startSeq":0,"nextAction":"-","review":None}
deliv = {"id":"D-LIVE","betId":"B-LIVE","spec":{"kind":"artifact","desiredOutput":"-","approach":"-","format":"-"},"acceptance":["-"],"status":"specified","tickets":[{"id":t,"url":url,"title":title,"nodeIds":["G1"]}],"selectedArtifactIds":[],"readyEvidenceIds":[]}
cmd = lambda ty, v: {"type":ty,"reason":"live check","sourceIds":[],"value":v}
print(json.dumps({"expectedRevision":0,"requestId":"live-setup","commands":[cmd("node.put",node),cmd("bet.put",bet),cmd("deliverable.put",deliv)]}))
PY
"$ORG" apply "$OUT/setup.json" --session "$MANAGER" --workspace "$W/ws" >/dev/null

echo "== execution session with the mod"
ATTACH=$(ask attach "/org-attach execution B-LIVE D-LIVE --workspace $W/ws --org $ORG" --plugin-dir "$ROOT/plugin")
echo "$ATTACH" | grep -q "attached as execution (bet B-LIVE, deliverable D-LIVE)" || fail "attach: $ATTACH"
EXEC=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["session_id"])' "$OUT/attach.json")
ok "/org-attach bound $EXEC"
run_exec() { name=$1; prompt=$2; shift 2; ask "$name" "$prompt" --plugin-dir "$ROOT/plugin" --resume "$EXEC" "$@"; }

echo "== U1: a status change through the Linear MCP"
U1=$(run_exec u1 "Move Linear issue $T to state \"$TARGET\" with the save_issue tool (id $T, state \"$TARGET\"). Then quote verbatim any text that came after the tool result. Do not submit anything." --allowedTools "$LINEAR")
echo "$U1" | grep -q "Organizer: $T changed" || fail "U1.1 no work-report request after the tool result: $U1"
ok "U1.1 the tool result ends with the work-report request"
[ "$(last_after)" = "$START_STATE -> $TARGET" ] || fail "U1.2 pending ticket_state is '$(last_after)'"
ok "U1.2 pending ticket_state $START_STATE -> $TARGET"
page_row | grep -q "$TARGET" || fail "U1.4 page row: $(page_row)"
ok "U1.4 the page shows $TARGET before any reconcile"
echo "   U1.3: session $MANAGER should now hold \"Organizer report E-… persisted (bet B-LIVE, deliverable D-LIVE, kind ticket_state)\""

echo "== U7: re-saving the current state"
N=$(count_kind ticket_state); H1=$(field "$(issue after-u1)" history)
run_exec u7 "Set Linear issue $T to state \"$TARGET\" again with save_issue (id $T, state \"$TARGET\"); it already is. Do not submit anything." --allowedTools "$LINEAR" >/dev/null
[ "$(count_kind ticket_state)" = "$N" ] || fail "U7 a no-op save added a ticket_state report"
H2=$(field "$(issue after-u7)" history)
[ "$H2" = "$H1" ] || fail "U7 Linear history grew on a no-op save ($H1 -> $H2): the mod's guard assumption is false"
ok "U7 no new report, Linear history unchanged ($H2 entries)"

echo "== U6: /org-sync sees a change made outside the mod session"
move outside-done Done
SYNC=$(run_exec u6 "/org-sync")
echo "$SYNC" | grep -q "1 linked ticket(s) checked" || fail "U6 sync: $SYNC"
[ "$(last_after)" = "$TARGET -> Done" ] || fail "U6 pending ticket_state is '$(last_after)'"
page_row | grep -q "Done" || fail "U6 page row: $(page_row)"
ok "U6 sync recorded $TARGET -> Done and the page shows it"

echo "== U2: a Bash org submit"
printf '%s' '{"kind":"context","text":"live U2: Bash org submit from a headless execution session","refs":[]}' > "$W/u2-report.json"
C=$(count_kind context)
run_exec u2 "Run exactly this Bash command and report its output: $ORG submit $W/u2-report.json --workspace $W/ws --session $EXEC" --allowedTools "Bash($ORG submit:*)" >/dev/null
[ "$(count_kind context)" = "$((C+1))" ] || fail "U2 the context report did not persist (see $OUT/u2.json)"
ok "U2 the Bash submit persisted a context report"
echo "   U2: session $MANAGER should now hold \"Organizer report E-… persisted (bet B-LIVE, deliverable D-LIVE, kind context)\""

echo "== restoring $T to $START_STATE"
move restore "$START_STATE"
[ "$(field "$(issue end)" status)" = "$START_STATE" ] || fail "restore: $T is not $START_STATE"
ok "all automated checks passed; $T is back to $START_STATE"
