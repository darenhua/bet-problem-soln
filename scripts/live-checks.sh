#!/bin/sh
# Live checks U1, U2, U3, U6, U7 (docs/COVERAGE.md), fully automated with headless Claude Code sessions and the real
# Linear MCP. It MOVES a real ticket, so it never runs by default: name a ticket approved for testing.
#
#   LIVE_TICKET=DRE-6 sh scripts/live-checks.sh
#
# The ticket is put back in the state it started in, also when a check fails. A scratch workspace, server and
# manager session are made and removed; the real .organizer/ is not touched. Every Linear fact is read from the raw
# tool results in the sessions' stream-json transcripts, never from a model's summary.
set -eu
: "${LIVE_TICKET:?set LIVE_TICKET to a Linear ticket approved for testing}"
ROOT=$(cd "$(dirname "$0")/.." && pwd)
ORG="$ROOT/bin/org"
T="$LIVE_TICKET"
PORT=${LIVE_PORT:-4471}
W=$(mktemp -d "${TMPDIR:-/tmp}/org-live.XXXXXX")
OUT="$W/out"; mkdir -p "$OUT"
SAVE=mcp__claude_ai_Linear__save_issue
GET=mcp__claude_ai_Linear__get_issue
SERVER_PID=; MANAGER_PID=; START_STATE=; MOVED=

py() { python3 "$ROOT/scripts/live-checks.py" "$@"; }
fail() { echo "FAIL: $*" >&2; exit 1; }
ok() { echo "pass: $*"; }

# Headless Claude with a stream-json transcript in $OUT/<name>.jsonl. $1 = name, $2 = prompt, rest = flags.
# Prints the final result text.
ask() { name=$1; prompt=$2; shift 2
  (cd "$ROOT" && claude -p --output-format stream-json --verbose "$@" -- "$prompt") > "$OUT/$name.jsonl" 2> "$OUT/$name.err" \
    || { echo "FAIL: $name: claude exited $? (see $OUT/$name.err)" >&2; return 1; }
  py result "$OUT/$name.jsonl"; }
# Reads the ticket with get_issue; prints the raw issue JSON from the tool result.
issue() { ask "$1" "Call the Linear get_issue tool once for $T with fields [\"title\",\"url\",\"status\",\"stateHistory\"]. Reply with only: done." --allowedTools "$GET" >/dev/null && py issue "$OUT/$1.jsonl"; }
# Sets the ticket's state from a session without the mod; checks the save really ran.
move() { ask "$1" "Use the Linear save_issue tool once to set issue $T to state \"$2\" (id $T, state \"$2\"). Reply with only: done." --allowedTools "$SAVE" >/dev/null && py called "$OUT/$1.jsonl" "$SAVE" >/dev/null; }
pending() { "$ORG" pending --workspace "$W/ws"; }
page_row() { node "$ROOT/scripts/page-ticket-status.mjs" "http://127.0.0.1:$PORT/" "Live check" "$T"; }
# Waits up to 60 s for a line in the manager's transcript matching a Python regex.
woken() { i=0; until py has "$OUT/manager.jsonl" "$1"; do i=$((i+1)); [ $i -gt 60 ] && return 1; sleep 1; done; }

cleanup() {
  status=$?
  if [ -n "$MOVED" ] && [ -n "$START_STATE" ]; then
    echo "== restoring $T to $START_STATE"
    if move restore "$START_STATE" && [ "$(issue end | py field status)" = "$START_STATE" ]; then echo "   $T is back to $START_STATE"
    else echo "WARNING: could not restore $T to $START_STATE; set it by hand" >&2; status=1; fi
  fi
  exec 9>&- 2>/dev/null || true
  [ -n "$MANAGER_PID" ] && { kill "$MANAGER_PID" 2>/dev/null || true; }
  [ -n "$SERVER_PID" ] && { kill "$SERVER_PID" 2>/dev/null || true; }
  if [ -f "$W/ws/.organizer/server.json" ]; then   # bin/org may be a wrapper: stop the server by its recorded pid too
    kill "$(py field pid < "$W/ws/.organizer/server.json")" 2>/dev/null || true
  fi
  rm -rf "$W"
  if [ "$status" -eq 0 ]; then echo "all automated checks passed"; else echo "live checks FAILED" >&2; fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

echo "== reading $T"
START=$(issue start)
START_STATE=$(echo "$START" | py field status); H0=$(echo "$START" | py field history)
echo "   $T is $START_STATE, $H0 history entries"
TARGET="In Progress"; [ "$START_STATE" = "In Progress" ] && TARGET="Todo"

echo "== scratch workspace $W/ws on port $PORT"
"$ORG" init --workspace "$W/ws" >/dev/null
"$ORG" serve --workspace "$W/ws" --port "$PORT" > "$OUT/server.log" 2>&1 & SERVER_PID=$!
i=0; until [ -f "$W/ws/.organizer/server.json" ]; do i=$((i+1)); [ $i -gt 50 ] && fail "server did not start"; sleep 0.2; done

echo "== manager: a live headless session that stays open, so its transcript shows each wake"
mkfifo "$OUT/manager.in"
(cd "$ROOT" && exec claude -p --input-format stream-json --output-format stream-json --verbose < "$OUT/manager.in" > "$OUT/manager.jsonl" 2> "$OUT/manager.err") & MANAGER_PID=$!
exec 9> "$OUT/manager.in"
printf '%s\n' '{"type":"user","message":{"role":"user","content":"You are a stand-in tree manager for an automated test. Use no tools. Reply to every message with only: OK."}}' >&9
i=0; until py has "$OUT/manager.jsonl" '"type": ?"result"'; do i=$((i+1)); [ $i -gt 90 ] && fail "manager session did not start"; sleep 1; done
MANAGER=$(py init "$OUT/manager.jsonl")
"$ORG" attach tree-manager --session "$MANAGER" --workspace "$W/ws" >/dev/null
echo "$START" | py setup "$T" > "$OUT/setup.json"
"$ORG" apply "$OUT/setup.json" --session "$MANAGER" --workspace "$W/ws" >/dev/null
ok "manager $MANAGER bound as tree manager"

echo "== execution session with the mod"
ATTACH=$(ask attach "/org-attach execution B-LIVE D-LIVE --workspace $W/ws --org $ORG" --plugin-dir "$ROOT/plugin")
echo "$ATTACH" | grep -q "attached as execution (bet B-LIVE, deliverable D-LIVE)" || fail "attach: $ATTACH"
EXEC=$(py init "$OUT/attach.jsonl")
ok "/org-attach bound $EXEC"
run_exec() { name=$1; prompt=$2; shift 2; ask "$name" "$prompt" --plugin-dir "$ROOT/plugin" --resume "$EXEC" "$@"; }

echo "== U1 and U3: a status change through the Linear MCP"
MOVED=1
U1=$(run_exec u1 "Move Linear issue $T to state \"$TARGET\" with the save_issue tool, once (id $T, state \"$TARGET\"). Then quote verbatim any text that came after the tool result. Do not submit anything." --allowedTools "$SAVE")
py called "$OUT/u1.jsonl" "$SAVE" >/dev/null || fail "U1 the session never called save_issue"
if py called "$OUT/u1.jsonl" "$GET" >/dev/null; then fail "U1 the session called get_issue itself, so the mod's own read is not proven"; fi
echo "$U1" | grep -q "Organizer: $T changed" || fail "U1.1 no work-report request after the tool result: $U1"
ok "U1.1 the tool result ends with the work-report request"
AFTER=$(issue after-u1)
E1=$(pending | py transition "$START" "$AFTER") || fail "U1.2 no pending ticket_state matching Linear's state ids"
ok "U1.2 pending $E1: ticket_state $START_STATE -> $TARGET with Linear's state ids; the mod read the state itself (the session had no get_issue)"
woken "Organizer report $E1 persisted \\(bet B-LIVE, deliverable D-LIVE, kind ticket_state\\)" || fail "U1.3 the manager was not woken for $E1"
ok "U1.3 the manager's transcript holds the wake for $E1"
page_row | grep -q "$TARGET (" || fail "U1.4 page row: $(page_row)"
ok "U1.4 the page shows $TARGET before any reconcile"

echo "== U7: re-saving the current state"
N=$(pending | py count ticket_state); H1=$(echo "$AFTER" | py field history)
run_exec u7 "Call the Linear save_issue tool once with id $T and state \"$TARGET\". Make the call even though the state may already be $TARGET; that is the point of this test. Do not submit anything." --allowedTools "$SAVE" >/dev/null
py called "$OUT/u7.jsonl" "$SAVE" >/dev/null || fail "U7 the session never made the no-op save_issue call"
[ "$(pending | py count ticket_state)" = "$N" ] || fail "U7 a no-op save added a ticket_state report"
H2=$(issue after-u7 | py field history)
[ "$H2" = "$H1" ] || fail "U7 Linear history grew on a no-op save ($H1 -> $H2): the mod's guard assumption is false"
ok "U7 the no-op save_issue ran; no new report; Linear history unchanged ($H2 entries, read from get_issue)"

echo "== U6: /org-sync sees a change made outside the mod session"
move outside-done Done || fail "U6 could not move $T to Done"
DONE=$(issue after-done)
SYNC=$(run_exec u6 "/org-sync")
echo "$SYNC" | grep -q "1 linked ticket(s) checked" || fail "U6 sync: $SYNC"
E6=$(pending | py transition "$AFTER" "$DONE") || fail "U6 no pending ticket_state $TARGET -> Done with Linear's state ids"
woken "Organizer report $E6 persisted|Organizer: [0-9]+ reports are pending" || fail "U6 the manager was not woken after the sync"
page_row | grep -q "Done (" || fail "U6 page row: $(page_row)"
ok "U6 sync recorded $E6 ($TARGET -> Done), the manager was woken, and the page shows Done"

echo "== U2: a Bash org submit wakes the manager"
printf '%s' '{"kind":"context","text":"live U2: Bash org submit from a headless execution session","refs":[]}' > "$W/u2-report.json"
C=$(pending | py count context)
run_exec u2 "Run exactly this Bash command and report its output: $ORG submit $W/u2-report.json --workspace $W/ws --session $EXEC" --allowedTools "Bash($ORG submit:*)" >/dev/null
[ "$(pending | py count context)" = "$((C+1))" ] || fail "U2 the context report did not persist (see $OUT/u2.jsonl)"
E2=$(pending | py last context)
woken "Organizer report $E2 persisted \\(bet B-LIVE, deliverable D-LIVE, kind context\\)" || fail "U2 the manager was not woken for $E2"
ok "U2 the Bash submit persisted $E2 and the manager's transcript holds its wake"
if py unsandboxed "$OUT/u2.jsonl"; then echo "   note: the session ran the submit with its Bash sandbox disabled (this machine's sandbox fails with a seccomp error)"; fi
