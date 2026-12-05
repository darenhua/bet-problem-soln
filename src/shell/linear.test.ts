import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TicketState as TicketStateSchema } from '../core/types';
import {
  LINEAR_TOOLS, classifyLinearCall, classifyChange, crossCheck, dedupeKey, deriveTransition, isFreshTransition,
  isMeaningful, normalizeStateType, parseCreateResult, parseIssueList, parseIssueResult, saveResultUpdatedAt, transitionKey, LIST_ISSUES_FIELDS,
  type TicketState,
} from './linear';

const root = fileURLToPath(new URL('../../', import.meta.url));
// Real data: get_issue on DRE-6 captured by the org-spike mod (tool.call e, model-visible text, raw $.mcp.call result).
const fixture = JSON.parse(readFileSync(`${root}fixtures/linear/get_issue-DRE-6.json`, 'utf8')) as {
  toolCallE: Record<string, unknown>; toolResultText: string; mcpCallResult: { content: { type: string; text: string }[]; isError: boolean };
};

// Real save_issue results seen in the build transcript (2026-12-05), trimmed to the fields that matter.
const SAVE_CREATE = JSON.stringify({
  id: 'DRE-6', uuid: '99493c7f-2e96-46c5-8505-a6096a91ca15',
  title: '[organizer test] Linear MCP create/read/update check — safe to ignore',
  url: 'https://linear.app/daren-dream/issue/DRE-6/organizer-test-linear-mcp-createreadupdate-check-safe-to-ignore',
  createdAt: '2026-12-05T11:00:59.710Z', updatedAt: '2026-12-05T11:00:59.710Z', status: 'Todo', statusType: 'unstarted', team: 'Dream',
});
const SAVE_CANCEL = JSON.stringify({
  id: 'DRE-6', uuid: '99493c7f-2e96-46c5-8505-a6096a91ca15', url: 'https://linear.app/daren-dream/issue/DRE-6/x',
  updatedAt: '2026-12-05T11:01:11.177Z', canceledAt: '2026-12-05T11:01:11.133Z', status: 'Canceled', statusType: 'canceled',
});
const S = {
  todo: { id: '81b7b1a5-b03e-48df-9da1-d13f4cccdff1', name: 'Todo', type: 'unstarted' },
  prog: { id: '907fd894-cc6d-4003-a3a3-5c7bd0c6a670', name: 'In Progress', type: 'started' },
  canc: { id: 'd56d1a31-53ac-4e39-8c2b-635dd5a1f6fa', name: 'Canceled', type: 'canceled' },
  done: { id: '165a7340-813d-4ce6-84eb-d1f6b9fca22c', name: 'Done', type: 'completed' },
  dup: { id: 'a32e5ea1-4da3-49c3-8b41-3546e61e7c87', name: 'Duplicate', type: 'duplicate' },
  back: { id: '7e009569-d674-4df1-a5c4-e5e55d1293ce', name: 'Backlog', type: 'backlog' },
};
type St = { id: string; name: string; type: string };
function issueText(states: [St, string][], top?: { status?: string; statusType?: string; updatedAt?: string }) {
  const last = states[states.length - 1]!;
  return JSON.stringify({
    id: 'DRE-9', uuid: 'u-9', url: 'https://linear.app/daren-dream/issue/DRE-9/t', title: 'T',
    status: top?.status ?? last[0].name, statusType: top?.statusType ?? last[0].type, updatedAt: top?.updatedAt ?? '2026-12-06T10:00:05.000Z',
    stateHistory: states.map(([state, startedAt], i) => ({ state, startedAt, endedAt: states[i + 1]?.[1] ?? null })),
  });
}
const mcp = (text: string, isError = false) => ({ content: [{ type: 'text', text }], isError });
const ts = (over: Partial<TicketState>): TicketState => ({ id: 'DRE-9', stateId: 's', name: 'n', type: 'started', updatedAt: null, ...over });

describe('copies', () => {
  it('plugin/hooks/linear.ts is byte-identical to src/shell/linear.ts', () => {
    expect(readFileSync(`${root}plugin/hooks/linear.ts`, 'utf8')).toBe(readFileSync(`${root}src/shell/linear.ts`, 'utf8'));
  });
  it('src/shell/linear.ts has no imports (the mod loads it)', () => {
    expect(readFileSync(`${root}src/shell/linear.ts`, 'utf8')).not.toMatch(/^\s*import\s/m);
  });
});

describe('classifyLinearCall', () => {
  it('save_issue with id + state is a transition candidate for that ticket', () => {
    expect(classifyLinearCall(LINEAR_TOOLS.saveIssue, { id: 'DRE-6', state: 'In Progress' })).toEqual({ kind: 'transition', ticketId: 'DRE-6' });
  });
  it('save_issue with id + duplicateOf or team is a candidate too (the read decides)', () => {
    expect(classifyLinearCall(LINEAR_TOOLS.saveIssue, { id: 'DRE-6', duplicateOf: 'DRE-2' }).kind).toBe('transition');
    expect(classifyLinearCall(LINEAR_TOOLS.saveIssue, { id: 'DRE-6', team: 'Other' }).kind).toBe('transition');
    expect(classifyLinearCall(LINEAR_TOOLS.saveIssue, { id: 'DRE-6', duplicateOf: null }).kind).toBe('ignore');
  });
  it('save_issue without id is a create (real create args)', () => {
    expect(classifyLinearCall(LINEAR_TOOLS.saveIssue, { team: 'DRE', title: 'x', description: 'y', state: 'Todo' })).toEqual({ kind: 'create' });
  });
  it('save_issue with id but no state-changing field is ignored', () => {
    expect(classifyLinearCall(LINEAR_TOOLS.saveIssue, { id: 'DRE-6', title: 'new title', addLabels: ['Bug'] })).toEqual({ kind: 'ignore' });
    expect(classifyLinearCall(LINEAR_TOOLS.saveIssue, { id: '', state: 'Done' })).toEqual({ kind: 'ignore' });
  });
  it('get_issue is a read; the real tool.call e classifies', () => {
    expect(classifyLinearCall(String(fixture.toolCallE.tool), fixture.toolCallE)).toEqual({ kind: 'read', ticketId: 'DRE-6' });
  });
  it('other Linear tools and non-Linear tools are ignored', () => {
    expect(classifyLinearCall(LINEAR_TOOLS.listIssues, { team: 'DRE', state: 'Done' })).toEqual({ kind: 'ignore' });
    expect(classifyLinearCall(LINEAR_TOOLS.listIssueStatuses, { team: 'DRE' })).toEqual({ kind: 'ignore' });
    expect(classifyLinearCall('mcp__claude_ai_Linear__save_comment', { issueId: 'DRE-6', body: 'Done!' })).toEqual({ kind: 'ignore' });
    expect(classifyLinearCall('mcp__claude_ai_Linear__merge_diff', { id: 'x' })).toEqual({ kind: 'ignore' });
    expect(classifyLinearCall('mcp__other__save_issue', { id: 'DRE-6', state: 'Done' })).toEqual({ kind: 'ignore' });
    expect(classifyLinearCall('Bash', { command: 'x' })).toEqual({ kind: 'ignore' });
    expect(classifyLinearCall(LINEAR_TOOLS.saveIssue, null)).toEqual({ kind: 'ignore' });
  });
});

describe('parseIssueResult on real data', () => {
  it('parses the raw $.mcp.call McpToolResult', () => {
    const p = parseIssueResult(fixture.mcpCallResult)!;
    expect(p.ticketId).toBe('DRE-6');
    expect(p.uuid).toBe('99493c7f-2e96-46c5-8505-a6096a91ca15');
    expect(p.url).toMatch(/^https:\/\/linear\.app\/daren-dream\/issue\/DRE-6\//);
    expect(p.current).toEqual({ id: 'DRE-6', stateId: S.canc.id, name: 'Canceled', type: 'canceled', updatedAt: '2026-12-05T11:01:11.177Z' });
    expect(p.history.map(h => h.name)).toEqual(['Todo', 'In Progress', 'Canceled']);
    expect(TicketStateSchema.parse(p.current)).toEqual(p.current);
  });
  it('parses the model-visible tool result text the same way', () => {
    const a = parseIssueResult(fixture.toolResultText)!;
    const b = parseIssueResult(fixture.mcpCallResult)!;
    expect(a.current).toEqual(b.current);
    expect(a.history).toEqual(b.history);
    expect(a.title).toBe('[organizer test] Linear MCP create/read/update check — safe to ignore');
  });
  it('reads structuredContent when present', () => {
    const p = parseIssueResult({ content: [], isError: false, structuredContent: JSON.parse(fixture.toolResultText) })!;
    expect(p.current.type).toBe('canceled');
  });
  it('error results, non-JSON and missing identifier give null', () => {
    expect(parseIssueResult(mcp(fixture.toolResultText, true))).toBeNull();
    expect(parseIssueResult(mcp('Issue not found'))).toBeNull();
    expect(parseIssueResult('{"uuid":"x"}')).toBeNull();
    expect(parseIssueResult(undefined)).toBeNull();
  });
  it('unknown or missing statusType is unknown, even if the name says Done', () => {
    const p = parseIssueResult(JSON.stringify({ id: 'DRE-9', status: 'Done' }))!;
    expect(p.current.type).toBe('unknown');
    expect(normalizeStateType('finished')).toBe('unknown');
    expect(normalizeStateType('duplicate')).toBe('duplicate');
  });
});

describe('deriveTransition', () => {
  it('real DRE-6: In Progress -> Canceled, before/after from the last two stateHistory entries', () => {
    const t = deriveTransition(parseIssueResult(fixture.mcpCallResult))!;
    expect(t.before).toEqual({ id: 'DRE-6', stateId: S.prog.id, name: 'In Progress', type: 'started', updatedAt: '2026-12-05T11:01:03.148Z' });
    expect(t.after).toEqual({ id: 'DRE-6', stateId: S.canc.id, name: 'Canceled', type: 'canceled', updatedAt: '2026-12-05T11:01:11.171Z' }); // stateHistory start, not the issue's updatedAt
    expect(t.at).toBe('2026-12-05T11:01:11.171Z');
    expect(TicketStateSchema.parse(t.before)).toEqual(t.before);
    expect(TicketStateSchema.parse(t.after)).toEqual(t.after);
  });
  it('one history entry gives before null', () => {
    const t = deriveTransition(parseIssueResult(issueText([[S.todo, '2026-12-06T10:00:00.000Z']])))!;
    expect(t.before).toBeNull();
    expect(t.after.type).toBe('unstarted');
  });
  it('no stateHistory (a read without it) gives no transition', () => {
    expect(deriveTransition(parseIssueResult(JSON.stringify({ id: 'DRE-9', status: 'Done', statusType: 'completed' })))).toBeNull();
    expect(deriveTransition(null)).toBeNull();
  });
  it('a read whose top-level status disagrees with the last entry is stale: no transition', () => {
    const text = issueText([[S.todo, '2026-12-06T10:00:00.000Z'], [S.prog, '2026-12-06T10:00:04.000Z']], { status: 'Done', statusType: 'completed' });
    expect(deriveTransition(parseIssueResult(text))).toBeNull();
  });
  it('history out of order is sorted by startedAt', () => {
    const text = JSON.stringify({
      id: 'DRE-9', status: 'Done', statusType: 'completed', updatedAt: '2026-12-06T10:00:09.000Z',
      stateHistory: [
        { state: S.done, startedAt: '2026-12-06T10:00:08.000Z', endedAt: null },
        { state: S.todo, startedAt: '2026-12-06T10:00:00.000Z', endedAt: '2026-12-06T10:00:04.000Z' },
        { state: S.prog, startedAt: '2026-12-06T10:00:04.000Z', endedAt: '2026-12-06T10:00:08.000Z' },
      ],
    });
    const t = deriveTransition(parseIssueResult(text))!;
    expect([t.before?.name, t.after.name]).toEqual(['In Progress', 'Done']);
  });
});

describe('dedupe keys', () => {
  it('exactly <ticketId>:<before.stateId>:<after.stateId>:<after.updatedAt> (docs/CONTRACTS.md)', () => {
    const t = deriveTransition(parseIssueResult(fixture.mcpCallResult))!;
    expect(dedupeKey(t.before, t.after)).toBe(`DRE-6:${S.prog.id}:${S.canc.id}:2026-12-05T11:01:11.171Z`);
  });
  it('none for a missing before, and no timestamp segment without updatedAt', () => {
    expect(dedupeKey(null, ts({ stateId: 'A', updatedAt: '2026-01-01T00:00:00Z' }))).toBe('DRE-9:none:A:2026-01-01T00:00:00Z');
    expect(dedupeKey(ts({ stateId: 'A' }), ts({ stateId: 'B' }))).toBe('DRE-9:A:B');
  });
  it('transitionKey and dedupeKey both ignore issue edits after the transition (SPEC §5.2.3)', () => {
    const states: [St, string][] = [[S.todo, '2026-12-06T10:00:00.000Z'], [S.prog, '2026-12-06T10:00:04.000Z']];
    const a = deriveTransition(parseIssueResult(issueText(states, { updatedAt: '2026-12-06T10:00:04.100Z' })))!;
    const b = deriveTransition(parseIssueResult(issueText(states, { updatedAt: '2026-12-06T11:30:00.000Z' })))!;
    expect(transitionKey(a)).toBe(transitionKey(b));
    expect(dedupeKey(a.before, a.after)).toBe(dedupeKey(b.before, b.after));
  });
});

describe('no false transitions', () => {
  it('a no-op save (state set to the current one) is not fresh: its last entry predates the save', () => {
    const text = issueText([[S.todo, '2026-12-06T10:00:00.000Z'], [S.prog, '2026-12-06T10:00:04.000Z']]);
    const t = deriveTransition(parseIssueResult(text))!;
    expect(isFreshTransition(t, '2026-12-06T12:00:00.000Z')).toBe(false);
  });
  it('the real cancel save is fresh against its stateHistory entry', () => {
    const t = deriveTransition(parseIssueResult(fixture.mcpCallResult))!;
    expect(isFreshTransition(t, saveResultUpdatedAt(mcp(SAVE_CANCEL)))).toBe(true);
  });
  it('no save timestamp: fresh (guards and dedupe still apply); no transition time: not fresh', () => {
    const t = deriveTransition(parseIssueResult(fixture.mcpCallResult))!;
    expect(isFreshTransition(t, null)).toBe(true);
    expect(isFreshTransition({ ...t, at: null }, '2026-12-05T11:01:11.177Z')).toBe(false);
  });
  it('crossCheck: real save result agrees with the read; a mismatch or error does not', () => {
    const t = deriveTransition(parseIssueResult(fixture.mcpCallResult))!;
    expect(crossCheck(mcp(SAVE_CANCEL), t.after)).toBe(true);
    expect(crossCheck(SAVE_CANCEL, t.after)).toBe(true);
    expect(crossCheck(mcp(SAVE_CREATE), t.after)).toBe(false);
    expect(crossCheck(mcp(SAVE_CANCEL, true), t.after)).toBe(false);
  });
});

describe('parseCreateResult', () => {
  it('parses the real create result', () => {
    expect(parseCreateResult(mcp(SAVE_CREATE))).toEqual({
      identifier: 'DRE-6', uuid: '99493c7f-2e96-46c5-8505-a6096a91ca15',
      url: 'https://linear.app/daren-dream/issue/DRE-6/organizer-test-linear-mcp-createreadupdate-check-safe-to-ignore',
      title: '[organizer test] Linear MCP create/read/update check — safe to ignore',
    });
  });
  it('error or URL-less results give null', () => {
    expect(parseCreateResult(mcp(SAVE_CREATE, true))).toBeNull();
    expect(parseCreateResult('{"id":"DRE-7"}')).toBeNull();
  });
});

describe('completed vs canceled vs reopened', () => {
  const st = (s: St, stateId = s.id) => ts({ stateId, name: s.name, type: normalizeStateType(s.type) });
  it('classifies by state type', () => {
    expect(classifyChange(st(S.prog), st(S.done))).toBe('completed');
    expect(classifyChange(st(S.prog), st(S.canc))).toBe('canceled');
    expect(classifyChange(st(S.prog), st(S.dup))).toBe('duplicate');
    expect(classifyChange(st(S.done), st(S.prog))).toBe('reopened');
    expect(classifyChange(st(S.canc), st(S.todo))).toBe('reopened');
    expect(classifyChange(st(S.todo), st(S.prog))).toBe('started');
    expect(classifyChange(st(S.back), st(S.todo))).toBe('moved');
    expect(classifyChange(st(S.prog), st(S.prog))).toBe('none');
  });
  it('meaningful: any type change; not: same state, same type, unknown after', () => {
    expect(isMeaningful(st(S.prog), st(S.done))).toBe(true);
    expect(isMeaningful(st(S.prog), st(S.canc))).toBe(true);
    expect(isMeaningful(st(S.done), st(S.prog))).toBe(true);
    expect(isMeaningful(st(S.todo), st(S.prog))).toBe(true);
    expect(isMeaningful(st(S.back), st(S.todo))).toBe(true);
    expect(isMeaningful(st(S.prog), st(S.prog))).toBe(false);
    expect(isMeaningful(st(S.prog), st({ id: 'x2', name: 'In Review', type: 'started' }))).toBe(false);
    expect(isMeaningful(st(S.prog), ts({ stateId: 'z', name: 'Done', type: 'unknown' }))).toBe(false);
  });
  it('a display name alone never makes a completion', () => {
    const p = parseIssueResult(JSON.stringify({
      id: 'DRE-9', status: 'Done', statusType: 'shipped', updatedAt: '2026-12-06T10:00:09.000Z',
      stateHistory: [{ state: { id: 'q', name: 'Done', type: 'shipped' }, startedAt: '2026-12-06T10:00:08.000Z', endedAt: null }],
    }))!;
    const t = deriveTransition(p)!;
    expect(t.after.type).toBe('unknown');
    expect(classifyChange(t.before, t.after)).toBe('unknown');
    expect(isMeaningful(t.before, t.after)).toBe(false);
  });
  it('the real DRE-6 read is a meaningful cancel', () => {
    const t = deriveTransition(parseIssueResult(fixture.mcpCallResult))!;
    expect(classifyChange(t.before, t.after)).toBe('canceled');
    expect(isMeaningful(t.before, t.after)).toBe(true);
  });
});

describe('projects, initiatives and project listings (flow 3)', () => {
  it('classifies creates of a project (with its initiative), an initiative, and a ticket in a project; updates are ignored', () => {
    expect(classifyLinearCall(LINEAR_TOOLS.saveProject, { name: 'D-FLOW · flow', addTeams: ['DRE'], addInitiatives: ['B-SAT · intent'] })).toEqual({ kind: 'create-project', initiatives: ['B-SAT · intent'] });
    expect(classifyLinearCall(LINEAR_TOOLS.saveProject, { name: 'x', setTeams: ['DRE'] })).toEqual({ kind: 'create-project', initiatives: [] });
    expect(classifyLinearCall(LINEAR_TOOLS.saveProject, { id: 'P-DRE-2', name: 'renamed' })).toEqual({ kind: 'ignore' });
    expect(classifyLinearCall(LINEAR_TOOLS.saveInitiative, { name: 'B-SAT · intent' })).toEqual({ kind: 'create-initiative' });
    expect(classifyLinearCall(LINEAR_TOOLS.saveInitiative, { id: 'I-1', status: 'Active' })).toEqual({ kind: 'ignore' });
    expect(classifyLinearCall(LINEAR_TOOLS.saveIssue, { team: 'DRE', title: 't', project: 'P-DRE-2' })).toEqual({ kind: 'create', project: 'P-DRE-2' });
  });

  it('parses a real list_issues page (team DRE, 2026-12-05) and an empty project listing (P-DRE-1)', () => {
    const page = JSON.stringify({
      issues: [{ id: 'DRE-6', uuid: '99493c7f-2e96-46c5-8505-a6096a91ca15', title: '[organizer test] Linear MCP create/read/update check — safe to ignore', url: 'https://linear.app/daren-dream/issue/DRE-6/x', status: 'Canceled', statusType: 'canceled', team: 'Dream' }],
      hasNextPage: true, cursor: '9abc1169-de0c-40a5-937f-8ad180acbce3',
    });
    expect(parseIssueList(mcp(page))).toEqual({
      issues: [{ ticketId: 'DRE-6', url: 'https://linear.app/daren-dream/issue/DRE-6/x', title: '[organizer test] Linear MCP create/read/update check — safe to ignore', status: 'Canceled', statusType: 'canceled' }],
      hasNextPage: true, cursor: '9abc1169-de0c-40a5-937f-8ad180acbce3',
    });
    expect(parseIssueList(mcp('{"issues":[],"hasNextPage":false}'))).toEqual({ issues: [], hasNextPage: false, cursor: null });
    expect(parseIssueList(mcp('Project not found', true))).toBeNull();
    expect(parseIssueList(mcp('{"id":"DRE-6"}'))).toBeNull();
  });

  it('parses a project create result shaped like get_project (id, url, name)', () => {
    expect(parseCreateResult(mcp(JSON.stringify({ id: 'P-DRE-1', uuid: 'cf6767e4-9021-4413-a5c7-9009a6555a08', name: 'Dream Team', url: 'https://linear.app/daren-dream/project/dream-team-95a7dbae587f' }))))
      .toEqual({ identifier: 'P-DRE-1', uuid: 'cf6767e4-9021-4413-a5c7-9009a6555a08', url: 'https://linear.app/daren-dream/project/dream-team-95a7dbae587f', title: 'Dream Team' });
  });

  it('asks list_issues only for fields it has (no stateHistory there)', () => {
    expect([...LIST_ISSUES_FIELDS]).toEqual(['id', 'url', 'title', 'status', 'statusType']);
    expect(LIST_ISSUES_FIELDS as readonly string[]).not.toContain('stateHistory');
  });
});
