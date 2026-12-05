#!/bin/sh
# Live check of flow 3's Linear writes (docs/LIVE-CHECKS.md "Linear writes"). It CREATES things in Linear that cannot be
# deleted: one initiative, two projects and one ticket, named "<prefix> · …". Run it only with the user's approval:
#
#   LIVE_WRITES_OK=1 LIVE_PREFIX="Organizer test" sh scripts/live-linear-writes.sh
#
# A headless bet-manager session with the mod makes them through the Linear MCP, as a pane would. The script checks the
# mod's create reports, links them with the tree manager's own apply, checks /org-sync's project discovery and ticket
# read, and the tracker page in Chrome. At the end the ticket is set to Canceled. Every Linear fact is read from the
# raw tool results in the stream-json transcripts. Raw results are kept in $LIVE_KEEP (default: the scratchpad).
set -eu
: "${LIVE_WRITES_OK:?set LIVE_WRITES_OK=1: this creates an initiative, two projects and a ticket that cannot be deleted}"
PREFIX=${LIVE_PREFIX:-Organizer test}
TEAM=${LIVE_TEAM:-DRE}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
ORG="$ROOT/bin/org"
PORT=${LIVE_PORT:-4472}
W=$(mktemp -d "${TMPDIR:-/tmp}/org-writes.XXXXXX")
OUT="$W/out"; mkdir -p "$OUT"
KEEP=${LIVE_KEEP:-$W/keep}; mkdir -p "$KEEP"
L=mcp__claude_ai_Linear__
SERVER_PID=; MANAGER_PID=; TICKET=

py() { python3 "$ROOT/scripts/live-checks.py" "$@"; }
fail() { echo "FAIL: $*" >&2; exit 1; }
ok() { echo "pass: $*"; }
ask() { name=$1; prompt=$2; shift 2
  (cd "$ROOT" && claude -p --output-format stream-json --verbose "$@" -- "$prompt") > "$OUT/$name.jsonl" 2> "$OUT/$name.err" \
    || { echo "FAIL: $name: claude exited $? (see $OUT/$name.err)" >&2; return 1; }
  py result "$OUT/$name.jsonl"; }
pending() { "$ORG" pending --workspace "$W/ws"; }
rev() { "$ORG" read --workspace "$W/ws" | py field revision; }
woken() { i=0; until py has "$OUT/manager.jsonl" "$1"; do i=$((i+1)); [ $i -gt 60 ] && return 1; sleep 1; done; }

cleanup() {
  status=$?
  if [ -n "$TICKET" ]; then
    echo "== setting $TICKET to Canceled"
    ask cancel "Use the Linear save_issue tool once: id $TICKET, state \"Canceled\". Reply with only: done." --allowedTools "${L}save_issue" >/dev/null \
      && py called "$OUT/cancel.jsonl" "${L}save_issue" >/dev/null && echo "   $TICKET is Canceled" \
      || { echo "WARNING: could not cancel $TICKET; cancel it by hand" >&2; status=1; }
  fi
  cp "$OUT"/*.jsonl "$KEEP/" 2>/dev/null || true
  exec 9>&- 2>/dev/null || true
  [ -n "$MANAGER_PID" ] && { kill "$MANAGER_PID" 2>/dev/null || true; }
  [ -n "$SERVER_PID" ] && { kill "$SERVER_PID" 2>/dev/null || true; }
  [ -f "$W/ws/.organizer/server.json" ] && { kill "$(py field pid < "$W/ws/.organizer/server.json")" 2>/dev/null || true; }
  [ "$KEEP" = "$W/keep" ] || rm -rf "$W"
  echo "transcripts: $KEEP"
  if [ "$status" -eq 0 ]; then echo "all Linear write checks passed"; else echo "Linear write checks FAILED" >&2; fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

echo "== scratch workspace $W/ws on port $PORT"
"$ORG" init --workspace "$W/ws" >/dev/null
"$ORG" serve --workspace "$W/ws" --port "$PORT" > "$OUT/server.log" 2>&1 & SERVER_PID=$!
i=0; until [ -f "$W/ws/.organizer/server.json" ]; do i=$((i+1)); [ $i -gt 50 ] && fail "server did not start"; sleep 0.2; done

mkfifo "$OUT/manager.in"
(cd "$ROOT" && exec claude -p --input-format stream-json --output-format stream-json --verbose < "$OUT/manager.in" > "$OUT/manager.jsonl" 2> "$OUT/manager.err") & MANAGER_PID=$!
exec 9> "$OUT/manager.in"
printf '%s\n' '{"type":"user","message":{"role":"user","content":"You are a stand-in tree manager for an automated test. Use no tools. Reply to every message with only: OK."}}' >&9
i=0; until py has "$OUT/manager.jsonl" '"type": ?"result"'; do i=$((i+1)); [ $i -gt 90 ] && fail "manager session did not start"; sleep 1; done
MANAGER=$(py init "$OUT/manager.jsonl")
"$ORG" attach tree-manager --session "$MANAGER" --workspace "$W/ws" >/dev/null
py wsetup "$PREFIX" > "$OUT/setup.json"
"$ORG" apply "$OUT/setup.json" --session "$MANAGER" --workspace "$W/ws" >/dev/null
ok "manager bound; bet B-W (explore) with deliverable D-W (exploring, one-liner)"

echo "== bet manager with the mod"
A=$(ask attach "/org-attach bet-manager B-W --workspace $W/ws --org $ORG" --plugin-dir "$ROOT/plugin")
echo "$A" | grep -q "attached as bet-manager" || fail "attach: $A"
BM=$(py init "$OUT/attach.jsonl")
run_bm() { name=$1; prompt=$2; shift 2; ask "$name" "$prompt" --plugin-dir "$ROOT/plugin" --resume "$BM" "$@"; }

echo "== creating the initiative, the explore project, the deliverable project and a ticket"
run_bm create "Make these four Linear calls in order, each exactly once, using each result's id in the next call. Do not submit anything and do not call any other tool.
1. save_initiative with name \"$PREFIX · bet\" and description \"Created by the organizer's live write check; safe to ignore.\"
2. save_project with name \"$PREFIX · bet · explore\", addTeams [\"$TEAM\"], addInitiatives [<the initiative's id from step 1>].
3. save_project with name \"$PREFIX · deliverable\", addTeams [\"$TEAM\"], addInitiatives [<the initiative's id from step 1>].
4. save_issue with team \"$TEAM\", project <the id of the project from step 3>, title \"$PREFIX · ticket\", state \"Todo\".
Then reply with only: done." --allowedTools "${L}save_initiative" "${L}save_project" "${L}save_issue" >/dev/null
py raw "$OUT/create.jsonl" save_initiative > "$KEEP/save_initiative.json" || fail "no save_initiative result"
py raw "$OUT/create.jsonl" save_project > "$KEEP/save_project.json" || fail "no save_project results"
py raw "$OUT/create.jsonl" save_issue > "$KEEP/save_issue.json" || fail "no save_issue result"
REFS=$(py refs "$OUT/create.jsonl") || fail "could not read refs from the raw results (see $KEEP)"
echo "$REFS" > "$KEEP/refs.json"
TICKET=$(echo "$REFS" | py field ticket)
ok "created (raw results in $KEEP): $(echo "$REFS" | py summary)"

N=$(pending | py count context)
[ "$N" -ge 4 ] || fail "the mod recorded $N create reports, expected 4 (initiative, two projects, ticket)"
pending | py created "$REFS" || fail "the create reports do not name what Linear returned"
ok "the mod recorded a context report for each create, with Linear's ids and URLs"

echo "== tree manager links the deliverable project (no tickets yet); /org-sync must discover the ticket"
echo "$REFS" | py wlink project "$(rev)" > "$OUT/link1.json"
"$ORG" apply "$OUT/link1.json" --session "$MANAGER" --workspace "$W/ws" >/dev/null
S1=$(run_bm sync1 "/org-sync")
echo "$S1" | grep -q "Linear project(s) listed, 1 unlinked ticket(s) found" || fail "sync1: $S1"
pending | py has_key "linear-discovered:" || fail "no discovery report after sync1"
ok "/org-sync listed the projects and found the unlinked ticket ($S1)"

echo "== tree manager links the ticket; the deliverable moves to implementing; the bet gets its links"
echo "$REFS" | py wlink full "$(rev)" > "$OUT/link2.json"
"$ORG" apply "$OUT/link2.json" --session "$MANAGER" --workspace "$W/ws" >/dev/null || fail "the reducer refused the full link"
S2=$(run_bm sync2 "/org-sync")
echo "$S2" | grep -q "1 linked ticket(s) checked" || fail "sync2: $S2"
echo "$S2" | grep -q "unlinked" && fail "sync2 still reports an unlinked ticket: $S2"
ok "/org-sync read the linked ticket ($S2)"

echo "== the tracker page"
node "$ROOT/scripts/page-tracker.mjs" "http://127.0.0.1:$PORT/" B-W "$TICKET" "$PREFIX" > "$OUT/page.txt" || fail "tracker page: $(cat "$OUT/page.txt")"
ok "the tracker shows the initiative, explore project, deliverable project and $TICKET with its Linear status"

echo "== Linear's side: the initiative holds both projects"
ask initiative "Call the Linear get_initiative tool once with query \"$(echo "$REFS" | py field initiative)\" and includeProjects true. Reply with only: done." --allowedTools "${L}get_initiative" >/dev/null
py raw "$OUT/initiative.jsonl" get_initiative > "$KEEP/get_initiative.json"
py initiative_has "$OUT/initiative.jsonl" "$REFS" || fail "the initiative does not list both projects (see $KEEP/get_initiative.json)"
ok "get_initiative lists both projects under the initiative"
