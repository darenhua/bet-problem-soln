# Mod spike results (2026-12-05, Claude Code 2.1.337)

Throwaway mod: `spike/org-spike.register.ts` (loaded with `claude -p --plugin-dir <org-spike folder>`).
Raw capture: `fixtures/linear/get_issue-DRE-6.json`.

| SPEC §11 spike item | Result | Evidence |
|---|---|---|
| `tool.call` hook fires on a Linear MCP tool call | **Proven** | matcher `{ tool: /^mcp__claude_ai_Linear__/ }` saw `mcp__claude_ai_Linear__get_issue`; `e.id === "DRE-6"` (tool args are spread onto `e`) |
| Hook sees the tool result after `next(e)` | **Proven** | `next(e).text` held the issue JSON; `isError` false |
| `$.mcp.call("claude.ai Linear","get_issue",{id,fields:[…,"stateHistory"]})` from inside the hook | **Proven** | returned `McpToolResult` with one text block of JSON incl. `stateHistory` (3 states with ids/types/times); no `structuredContent` |
| The mod's own `$.mcp.call` does not re-trigger its hook | **Proven** | hook entry counter stayed at 1 |
| `$.process.run` (local process) from the hook | **Proven** | `node -e …` exit 0 |
| Short model-visible instruction after a tool result | **Proven** | returning `{ ...ran, context: [...(ran.context ?? []), note] }`: the model quoted the note verbatim |
| Wake another session (`$.session.send({ to: { sessionId } })`) | **Proven** | a headless session's `/org-spike-send <this session id>` returned `{ isDelivered: true }` and the message arrived in the running interactive session as a cross-session message framed with `from-plugin="org-spike"` |
| Hook on a *status-changing* `save_issue` (id + state) | **Not run** | needs a ticket mutation: blocked on the user's approval of a disposable ticket (steps: docs/LIVE-CHECKS.md) |

Notes for the build: get_issue's JSON has `id` = identifier and `uuid` separately; stateHistory entries carry
`startedAt`/`endedAt` but no `updatedAt`. Delivery means queued, not read (types: SessionSendResult).

## Live run of the real mod (2026-12-05, after the build)

`claude -p --plugin-dir plugin` in a scratch copy of the sat-bets fixture (port 4465), with this interactive session
bound as tree manager through `bin/org attach … --session <id>`:
1. `/org-attach execution B-SAT D-FLOW --workspace <ws> --org <repo>/bin/org` printed
   "session ebe85036-… attached as execution (bet B-SAT, deliverable D-FLOW)", and `bin/org binding` showed the stored
   binding.
2. `/org-sync` in the same session (`--resume`) printed "spool: 0 replayed, 0 remaining; 0 linked ticket(s) checked;
   1 report(s) pending". The interactive session then received, framed `from-plugin="organizer-messenger"`:
   "Organizer report E-14783bfd persisted (bet B-CRIT, deliverable -, kind plan_patch). Read pending reports and
   reconcile using your skills."

This proves live: the mod loading, `/org-attach` → `org attach`, `$.process.run` of the CLI (`sync`, `read`,
`pending`, `binding`), and the pending wake to another session with the CONTRACTS text. It does not prove the wake after a
Bash `org submit`: Bash in headless sessions fails on this machine (seccomp). It also does not prove the hook on a
status-changing `save_issue` (U1).

Update (2026-12-05, later): both open points are now proven live by `scripts/live-checks.sh` (docs/LIVE-CHECKS.md): the hook on a status-changing `save_issue` (U1) and the wake after a Bash `org submit` (U2), each wake checked in a live manager session's transcript. The headless session got past the seccomp error by rerunning the submit with its sandbox disabled.
