# Linear MCP: tool names, fields and how the organizer uses them

Linear is reached only through the Linear MCP connector already set up in Claude Code (claude.ai connector, DREAM
workspace). The constants live in `src/shell/linear.ts`, and its byte-identical copy is `plugin/hooks/linear.ts`.

## Verified (2026-12-05, Claude Code 2.1.337)

| Fact | Source |
|---|---|
| `whoami` reports workspace `Dream` (`https://linear.app/daren-dream`), user Daren, admin | model-visible result in the build transcript |
| One team: key `DRE`, name `Dream`, id `dec174eb-e522-4e6b-8ab2-2fad17b2ecd3` | `list_teams` result |
| `save_issue {team, title, description, state:"Todo"}` created DRE-6. `save_issue {id:"DRE-6", state:"In Progress"}` then `{id, state:"Canceled"}` changed its status | build transcript |
| `get_issue {id, fields:[…,"stateHistory"]}` returns every state with its id, name, type, `startedAt` and `endedAt` | build transcript; my own read-only call; the spike's raw `$.mcp.call` result |
| A `tool.call` hook with `{ tool: /^mcp__claude_ai_Linear__/ }` fires on these calls, and `e` holds the arguments spread (`e.id`, `e.tool`, `e.tool_use_id`) | org-spike mod, headless session, `fixtures/linear/get_issue-DRE-6.json` |
| `$.mcp.call('claude.ai Linear','get_issue',{id,fields})` works inside that hook after `next(e)`, and does not re-enter the hook | org-spike |
| `get_issue` with no `fields` (the default response, which the model gets) also includes `stateHistory` | `toolResultText` in the spike fixture |

## Tool names

| Use | Name in a `tool.call` hook | For `$.mcp.call` |
|---|---|---|
| server | prefix `mcp__claude_ai_Linear__` | `'claude.ai Linear'` (`claude_ai_Linear` is also accepted) |
| create / update | `mcp__claude_ai_Linear__save_issue` | `save_issue` (the mod never calls it) |
| read one | `mcp__claude_ai_Linear__get_issue` | `get_issue` |
| list | `mcp__claude_ai_Linear__list_issues` | |
| team statuses | `mcp__claude_ai_Linear__list_issue_statuses` (`{team}`) | |

## Arguments

- **`save_issue`**: with `id` (identifier or UUID) it updates; without `id` it creates, and `team` and `title` are required.
  - `state` takes a type, name or id.
  - Other fields: `duplicateOf`, `team`, `title`, `description`, `assignee`, `labels`/`addLabels`/`removeLabels`, `priority`, `project`, `cycle`, `parentId`, `links`, `patch`, and more.
- **`get_issue`**: `{ id, fields? }`. `fields` is a subset of `id`, `uuid`, `title`, `url`, `status`, `statusType`, `updatedAt`, `stateHistory`, `startedAt`, `completedAt`, `canceledAt`, `team`, `teamId`, `assignee`, …. `id` is always returned.

## Results (MCP `content[0].text` is JSON; no `structuredContent` was seen)

`save_issue` (a create or an update):

```json
{"id":"DRE-6","uuid":"99493c7f-…","title":"…","url":"https://linear.app/daren-dream/issue/DRE-6/…",
 "createdAt":"…","updatedAt":"2026-12-05T11:01:11.177Z","startedAt":"…","canceledAt":"…","completedAt":null,
 "status":"Canceled","statusType":"canceled","team":"Dream","teamId":"dec174eb-…", "…": "…"}
```

It has a status name and type but **no state id**.

`get_issue` with `fields: ["uuid","url","title","status","statusType","updatedAt","stateHistory"]`:

```json
{"uuid":"99493c7f-…","url":"…","title":"…","status":"Canceled","statusType":"canceled",
 "updatedAt":"2026-12-05T11:01:11.177Z",
 "stateHistory":[
  {"state":{"id":"81b7b1a5-…","name":"Todo","type":"unstarted"},"startedAt":"2026-12-05T11:00:59.710Z","endedAt":"2026-12-05T11:01:03.148Z"},
  {"state":{"id":"907fd894-…","name":"In Progress","type":"started"},"startedAt":"2026-12-05T11:01:03.148Z","endedAt":"2026-12-05T11:01:11.171Z"},
  {"state":{"id":"d56d1a31-…","name":"Canceled","type":"canceled"},"startedAt":"2026-12-05T11:01:11.171Z","endedAt":null}],
 "id":"DRE-6"}
```

- `id` is the identifier (`DRE-6`). `uuid` is separate.
- The history entries have no `updatedAt`. Each entry's `startedAt` is when that state was entered.

## DRE workflow states (`list_issue_statuses {team:"DRE"}`)

| Name | Type | State id |
|---|---|---|
| Backlog | backlog | 7e009569-d674-4df1-a5c4-e5e55d1293ce |
| Todo | unstarted | 81b7b1a5-b03e-48df-9da1-d13f4cccdff1 |
| In Progress | started | 907fd894-cc6d-4003-a3a3-5c7bd0c6a670 |
| Done | completed | 165a7340-813d-4ce6-84eb-d1f6b9fca22c |
| Canceled | canceled | d56d1a31-53ac-4e39-8c2b-635dd5a1f6fa |
| Duplicate | duplicate | a32e5ea1-4da3-49c3-8b41-3546e61e7c87 |

The mod classifies a state by its type, never by its name. A type not in the list is `unknown`.

## How the mod uses them

1. **Classify** (`classifyLinearCall`).
   - `save_issue` with `id` and any of `state`, `duplicateOf`, `team` is a transition candidate. Only `state` is verified. `duplicateOf` and `team` are assumed to be able to move the state, and the read decides.
   - `save_issue` without `id` is a create.
   - `get_issue` is a read.
   - Everything else is ignored, including `merge_diff` and comment tools, which carry no ticket id. `/org-sync` is the recovery for those.
2. **Read**: `$.mcp.call('claude.ai Linear','get_issue',{id, fields: GET_ISSUE_FIELDS})`, then `parseIssueResult` and `deriveTransition`.
   - The last two `stateHistory` entries (sorted by `startedAt`) give `before` and `after`.
   - `after.updatedAt` and `before.updatedAt` are each state's `startedAt` from `stateHistory` (SPEC §5.2.3), so unrelated later edits never change a transition's dedupe key.
   - A read whose top-level status disagrees with the last entry is treated as stale.
3. **Cross-check**: the `save_issue` result's `status` and `statusType` must match `after`, or the mod falls back to asking the session to read.
4. **No-op guard** (`isFreshTransition`): the last entry's `startedAt` must be within 10 s of the save result's `updatedAt`. It applies on both read paths: the mod's own `$.mcp.call` read, and the session's own `get_issue` when the mod had to fall back (the mod keeps the save's `updatedAt` until that read arrives).
   - Assumed, not verified (checking it would mean changing a ticket): a save that sets the current state again adds no history entry, so nothing is submitted. Live verification is BLOCKED ON USER (docs/COVERAGE.md U7: needs an approved disposable ticket); the tests cover only a synthetic fixture. A history entry that repeats the previous state id is skipped explicitly.
   - `transitionKey` (ticket, both state ids, entry `startedAt`) stops the same session from resubmitting a transition.
5. **Dedupe key** (docs/CONTRACTS.md): `<ticketId>:<before.stateId|none>:<after.stateId>:<after.updatedAt>`.
6. **Work-report request**: `isMeaningful` is true when the state type changed, which covers completed, canceled, duplicate, reopened (from a closed type to an open one) and started.

**Dedupe and later edits.** The key's timestamp is the last `stateHistory` entry's `startedAt`, so an unrelated edit after the transition leaves the key unchanged and a later `/org-sync` or another session's read cannot record the same transition twice.
