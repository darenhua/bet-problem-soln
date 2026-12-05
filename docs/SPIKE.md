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
| Hook on a *status-changing* `save_issue` (id + state) | **Not run** | needs a ticket mutation: blocked on the user's approval of a disposable ticket (see README "Live smoke test") |

Notes for the build: get_issue's JSON has `id` = identifier and `uuid` separately; stateHistory entries carry
`startedAt`/`endedAt` but no `updatedAt`. Delivery means queued, not read (types: SessionSendResult).
