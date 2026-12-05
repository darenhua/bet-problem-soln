// Linear MCP adapter: tool names, result parsing and the pure transition classifier (SPEC §5.2).
// PURE and import-free on purpose: plugin/hooks/linear.ts is a byte-identical copy that the
// messenger mod loads (a mod may import only files inside its plugin folder, and has no Node).
// src/shell/linear.test.ts asserts the copies match. Edit this file, then copy it over.
//
// Pinned 2026-12-05 from real results in the DREAM workspace (team DRE, ticket DRE-6); see
// docs/LINEAR-MCP.md for the raw shapes.

/** Server name as /mcp lists it; `$.mcp.call` takes this (or `claude_ai_Linear`). */
export const LINEAR_SERVER = 'claude.ai Linear';
/** Prefix of the connector's tool names as a `tool.call` hook sees them. */
export const LINEAR_TOOL_PREFIX = 'mcp__claude_ai_Linear__';
export const LINEAR_TOOL_RE = /^mcp__claude_ai_Linear__/;
export const LINEAR_TOOLS = {
  saveIssue: 'mcp__claude_ai_Linear__save_issue',
  getIssue: 'mcp__claude_ai_Linear__get_issue',
  listIssues: 'mcp__claude_ai_Linear__list_issues',
  listIssueStatuses: 'mcp__claude_ai_Linear__list_issue_statuses',
  getIssueStatus: 'mcp__claude_ai_Linear__get_issue_status',
  saveProject: 'mcp__claude_ai_Linear__save_project',
  saveInitiative: 'mcp__claude_ai_Linear__save_initiative',
  getProject: 'mcp__claude_ai_Linear__get_project',
  listInitiatives: 'mcp__claude_ai_Linear__list_initiatives',
} as const;
/**
 * The `fields` the mod asks list_issues for when it discovers a project's tickets (`list_issues {project, fields}`,
 * verified 2026-12-05 on P-DRE-1). list_issues has no `stateHistory`: each new ticket is then read with get_issue.
 */
export const LIST_ISSUES_FIELDS = ['id', 'url', 'title', 'status', 'statusType'] as const;
/** At most this many list_issues pages (`hasNextPage` / `cursor`) per project and sync. */
export const LIST_ISSUES_MAX_PAGES = 10;
/** The `fields` the mod asks get_issue for. `id` (the identifier) is always included by the server. */
export const GET_ISSUE_FIELDS = ['uuid', 'url', 'title', 'status', 'statusType', 'updatedAt', 'stateHistory'] as const;
/**
 * save_issue arguments that (with `id`) can change the workflow state. `state` is verified;
 * `duplicateOf` (Linear moves a duplicate to the team's duplicate state) and `team` (a team move
 * remaps the state) are assumed. They only make the call a candidate: the authoritative read decides.
 */
export const STATE_CHANGING_SAVE_ARGS = ['state', 'duplicateOf', 'team'] as const;

export const TICKET_STATE_TYPES = ['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled', 'duplicate', 'unknown'] as const;
export type TicketStateType = (typeof TICKET_STATE_TYPES)[number];
/** Structural copy of core's TicketState (src/core/types.ts); kept local so this file has no imports. */
export type TicketState = { id: string; stateId: string; name: string; type: TicketStateType; updatedAt: string | null };

export type LinearCall =
  | { kind: 'transition'; ticketId: string }
  /** save_issue without id; `project` is the project argument when given (the deliverable's or explore project). */
  | { kind: 'create'; project?: string }
  /** save_project without id: a deliverable's or a bet's explore project; `initiatives` from `addInitiatives`/`setInitiatives`. */
  | { kind: 'create-project'; initiatives: string[] }
  /** save_initiative without id: a bet's initiative. */
  | { kind: 'create-initiative' }
  | { kind: 'read'; ticketId: string }
  | { kind: 'ignore' };

export type HistoryEntry = { stateId: string; name: string; type: TicketStateType; startedAt: string | null; endedAt: string | null };
export type ParsedIssue = {
  /** The identifier (`DRE-6`), never the UUID. */
  ticketId: string;
  uuid: string | null;
  url: string | null;
  title: string | null;
  /** From the top-level `status` / `statusType`; `stateId` from the last history entry ('' without history). */
  current: TicketState;
  /** stateHistory, oldest first. Empty when the read did not ask for it. */
  history: HistoryEntry[];
};
/**
 * `after.updatedAt` is the current state's `stateHistory` `startedAt`, not the issue's `updatedAt` (that is
 * only the fallback when the entry has no `startedAt`); it is the timestamp docs/CONTRACTS.md keys dedupe on.
 * `before.updatedAt` is the earlier entry's `startedAt`. `at` is the last entry's `startedAt` alone (null
 * without one): stable across unrelated edits, so the mod uses it to recognise a transition it already sent.
 */
export type Transition = { before: TicketState | null; after: TicketState; at: string | null };
export type ChangeKind = 'completed' | 'canceled' | 'duplicate' | 'reopened' | 'started' | 'moved' | 'none' | 'unknown';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

export function normalizeStateType(t: unknown): TicketStateType {
  return typeof t === 'string' && (TICKET_STATE_TYPES as readonly string[]).includes(t) ? (t as TicketStateType) : 'unknown';
}

/** Which Linear tool (short name) a tool.call names, or null when it is not a Linear MCP tool. */
export function linearToolName(toolName: string): string | null {
  return LINEAR_TOOL_RE.test(toolName) ? toolName.slice(LINEAR_TOOL_PREFIX.length) : null;
}

/**
 * Classifies a Linear MCP tool call by its arguments alone (before it runs).
 * `transition` is only a candidate: the state is never inferred from the `state` argument.
 */
export function classifyLinearCall(toolName: string, args: unknown): LinearCall {
  const name = linearToolName(toolName);
  if (name === null || !isObj(args)) return { kind: 'ignore' };
  const id = str(args.id);
  if (name === 'save_issue') {
    if (id === null) {
      if ('id' in args) return { kind: 'ignore' };
      const project = str(args.project);
      return project === null ? { kind: 'create' } : { kind: 'create', project };
    }
    const changes = STATE_CHANGING_SAVE_ARGS.some(k => args[k] !== undefined && args[k] !== null);
    return changes ? { kind: 'transition', ticketId: id } : { kind: 'ignore' };
  }
  if (name === 'save_project' && !('id' in args)) {
    const list = Array.isArray(args.addInitiatives) ? args.addInitiatives : Array.isArray(args.setInitiatives) ? args.setInitiatives : [];
    return { kind: 'create-project', initiatives: list.filter((x): x is string => typeof x === 'string' && x.length > 0) };
  }
  if (name === 'save_initiative' && !('id' in args)) return { kind: 'create-initiative' };
  if (name === 'get_issue' && id !== null) return { kind: 'read', ticketId: id };
  return { kind: 'ignore' };
}

/** One ticket of a list_issues page. No state id and no history: a listing only finds tickets. */
export type ListedIssue = { ticketId: string; url: string | null; title: string | null; status: string; statusType: TicketStateType };
/** Parses a list_issues result (`{ issues: [...], hasNextPage, cursor }`). Null when it is an error or has no `issues`. */
export function parseIssueList(input: unknown): { issues: ListedIssue[]; hasNextPage: boolean; cursor: string | null } | null {
  const o = resultJson(input);
  if (o === null || !Array.isArray(o.issues)) return null;
  const issues: ListedIssue[] = [];
  for (const i of o.issues) {
    if (!isObj(i)) continue;
    const ticketId = str(i.id);
    if (ticketId === null) continue;
    issues.push({ ticketId, url: str(i.url), title: str(i.title), status: typeof i.status === 'string' ? i.status : '', statusType: normalizeStateType(i.statusType) });
  }
  return { issues, hasNextPage: o.hasNextPage === true, cursor: str(o.cursor) };
}

/** The JSON object a tool result carries: structuredContent, JSON in text blocks, a raw string, or an object. */
export function resultJson(input: unknown): Obj | null {
  if (typeof input === 'string') return parseJsonObject(input);
  if (!isObj(input)) return null;
  if (input.isError === true) return null;
  if (isObj(input.structuredContent)) return input.structuredContent;
  if (Array.isArray(input.content)) {
    const text = input.content
      .map(b => (isObj(b) && b.type === 'text' && typeof b.text === 'string' ? b.text : ''))
      .join('');
    return parseJsonObject(text);
  }
  if (typeof input.text === 'string' && !('id' in input)) return parseJsonObject(input.text);
  return input;
}

function parseJsonObject(text: string): Obj | null {
  const t = text.trim();
  if (!t.startsWith('{')) return null;
  try {
    const v: unknown = JSON.parse(t);
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

function parseHistory(v: unknown): HistoryEntry[] {
  if (!Array.isArray(v)) return [];
  const out: HistoryEntry[] = [];
  for (const h of v) {
    if (!isObj(h) || !isObj(h.state)) continue;
    const stateId = str(h.state.id);
    if (stateId === null) continue;
    out.push({
      stateId,
      name: typeof h.state.name === 'string' ? h.state.name : '',
      type: normalizeStateType(h.state.type),
      startedAt: str(h.startedAt),
      endedAt: str(h.endedAt),
    });
  }
  // Oldest first; entries without a start keep their place.
  return out
    .map((h, i) => ({ h, i }))
    .sort((a, b) => (a.h.startedAt && b.h.startedAt && a.h.startedAt !== b.h.startedAt ? (a.h.startedAt < b.h.startedAt ? -1 : 1) : a.i - b.i))
    .map(x => x.h);
}

/** Parses a get_issue result. Null when it is an error or carries no identifier. */
export function parseIssueResult(input: unknown): ParsedIssue | null {
  const o = resultJson(input);
  if (o === null) return null;
  const ticketId = str(o.id);
  if (ticketId === null) return null;
  const history = parseHistory(o.stateHistory);
  const last = history[history.length - 1];
  return {
    ticketId,
    uuid: str(o.uuid),
    url: str(o.url),
    title: str(o.title),
    current: {
      id: ticketId,
      stateId: last ? last.stateId : '',
      name: typeof o.status === 'string' ? o.status : '',
      type: normalizeStateType(o.statusType),
      updatedAt: str(o.updatedAt),
    },
    history,
  };
}

/**
 * The verified before/after from the last two stateHistory entries (state ids, names, types).
 * Null without history, or when the last entry disagrees with the top-level status (a stale read).
 */
export function deriveTransition(issue: ParsedIssue | null): Transition | null {
  if (issue === null || issue.history.length === 0) return null;
  const last = issue.history[issue.history.length - 1];
  if (last === undefined) return null;
  if (issue.current.type !== 'unknown' && last.type !== issue.current.type) return null;
  if (issue.current.name !== '' && last.name !== '' && last.name !== issue.current.name) return null;
  const prev = issue.history.length > 1 ? issue.history[issue.history.length - 2] : undefined;
  const toState = (h: HistoryEntry, updatedAt: string | null): TicketState => ({ id: issue.ticketId, stateId: h.stateId, name: h.name, type: h.type, updatedAt });
  return {
    before: prev ? toState(prev, prev.startedAt) : null,
    // SPEC §5.2.3: the verified time is when stateHistory says the state began, not the issue's updatedAt
    // (which moves on unrelated edits and would give an already-recorded transition a new dedupe key).
    after: toState(last, last.startedAt ?? issue.current.updatedAt),
    at: last.startedAt,
  };
}

/** Identity of a transition that survives unrelated issue edits: ticket, both state ids, and when the state was entered. */
export function transitionKey(t: Transition): string {
  return `${t.after.id}:${t.before ? t.before.stateId : 'none'}:${t.after.stateId}:${t.at ?? ''}`;
}

/** docs/CONTRACTS.md "Ticket transition dedupe". Without a timestamp the last segment is left off. */
export function dedupeKey(before: TicketState | null, after: TicketState): string {
  const base = `${after.id}:${before ? before.stateId : 'none'}:${after.stateId}`;
  return after.updatedAt ? `${base}:${after.updatedAt}` : base;
}

/**
 * Parses a create result into the new entity's reference: a save_issue result (`id` identifier, `url`, `title`), or a
 * save_project / save_initiative result, assumed shaped like get_project (`id`, `url`, `name`; not yet seen live).
 */
export function parseCreateResult(input: unknown): { identifier: string; uuid: string | null; url: string; title: string } | null {
  const o = resultJson(input);
  if (o === null) return null;
  const identifier = str(o.id);
  const url = str(o.url);
  if (identifier === null || url === null) return null;
  return { identifier, uuid: str(o.uuid), url, title: typeof o.title === 'string' ? o.title : typeof o.name === 'string' ? o.name : '' };
}

/** save_issue's result has status + statusType but no state id: a cross-check, never the source. */
export function crossCheck(saveResult: unknown, after: TicketState): boolean {
  const o = resultJson(saveResult);
  if (o === null) return false;
  return o.status === after.name && normalizeStateType(o.statusType) === after.type;
}

/** The issue `updatedAt` a save_issue result reports, if any. */
export function saveResultUpdatedAt(saveResult: unknown): string | null {
  const o = resultJson(saveResult);
  return o === null ? null : str(o.updatedAt);
}

/**
 * Whether the transition was made by the save that just ran: the state was entered (`t.at`) within
 * `windowMs` of the save's own `updatedAt` (both server clocks). A save that set the current
 * state again adds no history entry, so its last entry is old and this is false.
 * With no save timestamp, true (dedupe and the last-submitted guard still apply).
 */
export function isFreshTransition(t: Transition, saveUpdatedAt: string | null, windowMs = 10_000): boolean {
  if (saveUpdatedAt === null) return true;
  if (t.at === null) return false;
  const a = Date.parse(t.at);
  const s = Date.parse(saveUpdatedAt);
  if (Number.isNaN(a) || Number.isNaN(s)) return false;
  return Math.abs(s - a) <= windowMs;
}

const CLOSED: readonly TicketStateType[] = ['completed', 'canceled', 'duplicate'];
const OPEN: readonly TicketStateType[] = ['triage', 'backlog', 'unstarted', 'started'];

/** What kind of change a transition is, classified by state type only (never by display name). */
export function classifyChange(before: TicketState | null, after: TicketState): ChangeKind {
  if (after.type === 'unknown') return 'unknown';
  if (before !== null && before.stateId === after.stateId) return 'none';
  if (after.type === 'completed' || after.type === 'canceled' || after.type === 'duplicate') {
    return before !== null && before.type === after.type ? 'moved' : after.type;
  }
  if (before !== null && CLOSED.includes(before.type) && OPEN.includes(after.type)) return 'reopened';
  if (before !== null && before.type === after.type) return 'moved';
  if (after.type === 'started') return 'started';
  return before === null ? 'none' : 'moved';
}

/** Whether to ask the session for a factual `work` report (§5.2 step 4): the state type changed. */
export function isMeaningful(before: TicketState | null, after: TicketState): boolean {
  const k = classifyChange(before, after);
  if (k === 'completed' || k === 'canceled' || k === 'duplicate' || k === 'reopened' || k === 'started') return true;
  return k === 'moved' && before !== null && before.type !== 'unknown' && before.type !== after.type;
}
