// Flow 3: the outcome bet tracker selector. A bet is a Linear initiative with an explore project and a results sheet;
// each deliverable is a Linear project whose tickets carry their latest observed Linear status.
import { describe, expect, it } from 'vitest';
import seed from '../../examples/seed-state.json';
import type { Binding, Entry, EntryData, Report, State, TicketState } from './types';
import { State as StateSchema } from './types';
import { selectBetTracker, ticketProgress } from './select';

const base = (): State => StateSchema.parse(structuredClone(seed));
function withEntries(state: State, ...items: { id: string; data: EntryData; scope?: Entry['scope'] }[]): State {
  const start = state.entries.length;
  const entries = items.map((it, i) => ({ id: it.id, seq: start + i + 1, at: `2026-12-05T10:${String(start + i).padStart(2, '0')}:00Z`, scope: it.scope ?? {}, actor: 'test', data: it.data }));
  return { ...state, revision: state.revision + entries.length, entries: [...state.entries, ...entries] };
}
const exec: Binding = { sessionId: 's-exec', role: 'execution', betId: 'B-SAT', deliverableId: 'D-FLOW' };
const bm: Binding = { sessionId: 's-bm', role: 'bet-manager', betId: 'B-SAT' };
const st = (ticket: string, stateId: string, name: string, type: TicketState['type']): Report =>
  ({ kind: 'ticket_state', before: null, after: { id: ticket, stateId, name, type, updatedAt: '2026-12-05T10:30:00Z' } });
const rep = (id: string, payload: Report, from: Binding = exec, dedupeKey?: string) =>
  ({ id, scope: { betId: from.betId, ...(from.deliverableId ? { deliverableId: from.deliverableId } : {}) }, data: { kind: 'report' as const, from, payload, ...(dedupeKey ? { dedupeKey } : {}) } });
const t = (id: string) => ({ id, url: `https://linear.app/daren-dream/issue/${id}/x`, title: `ticket ${id}`, nodeIds: ['F1'] });
const PROJ = { id: 'P-DRE-2', url: 'https://linear.app/daren-dream/project/flow', name: 'D-FLOW · the flow' };
const EXPLORE = { id: 'P-DRE-3', url: 'https://linear.app/daren-dream/project/explore', name: 'B-SAT · explore' };
const INIT = { id: 'init-1', url: 'https://linear.app/daren-dream/initiative/b-sat', name: 'B-SAT · faithful writing' };

function linked(): State {
  const s = base();
  s.bets = s.bets.map((b) => (b.id === 'B-SAT' ? { ...b, linearInitiative: INIT, exploreProject: EXPLORE, exploreTickets: [t('DRE-20')], resultsSheetUrl: 'https://claude.ai/artifact/sheet' } : b));
  s.deliverables = s.deliverables.map((d) =>
    d.id === 'D-FLOW' ? { ...d, title: 'One flow a peer walks: rant → brief → draft → revision', status: 'implementing' as const, linearProject: PROJ, tickets: [t('DRE-21'), t('DRE-22'), t('DRE-23'), t('DRE-24')] }
    : d.id === 'D-PERSON' ? { ...d, title: 'One peer with a real writing task' } : d);
  return s;
}

describe('selectBetTracker', () => {
  it('a bet without links shows its gaps; rows start exploring with the step that moves them on', () => {
    const tr = selectBetTracker(base(), 'B-SAT')!;
    expect(tr.initiative).toBeNull();
    expect(tr.gaps).toEqual(['no Linear initiative linked', 'no results sheet (an outcome bet leaves explore only with it)']);
    expect(tr.pipeline).toEqual({ exploring: 4, implementing: 0, ready: 0 });
    expect(tr.rows.every((r) => r.status === 'exploring' && r.next === 'write its one-liner')).toBe(true);
    expect(selectBetTracker(base(), 'nope')).toBeNull();
  });

  it('shows initiative, results sheet, explore project, and per row its one-liner, project, nested tickets with latest status and done/total', () => {
    const s = withEntries(linked(),
      rep('E-1', st('DRE-21', 'done', 'Done', 'completed')),
      rep('E-2', st('DRE-22', 'prog', 'In Progress', 'started')),
      rep('E-3', st('DRE-23', 'canc', 'Canceled', 'canceled')),
      rep('E-4', st('DRE-20', 'done', 'Done', 'completed'), bm),
    );
    const tr = selectBetTracker(s, 'B-SAT')!;
    expect(tr).toMatchObject({ initiative: INIT, resultsSheetUrl: 'https://claude.ai/artifact/sheet', exploreProject: EXPLORE, gaps: [] });
    expect(tr.explore).toMatchObject({ done: 1, total: 1 });
    const flow = tr.rows.find((r) => r.id === 'D-FLOW')!;
    expect(flow).toMatchObject({ oneLiner: 'One flow a peer walks: rant → brief → draft → revision', status: 'implementing', project: PROJ, done: 1, total: 3, next: 'do each ticket (2 left)' });
    expect(flow.tickets.map((x) => [x.id, x.latest?.name ?? null])).toEqual([['DRE-21', 'Done'], ['DRE-22', 'In Progress'], ['DRE-23', 'Canceled'], ['DRE-24', null]]);
    expect(tr.rows.find((r) => r.id === 'D-PERSON')!.next).toBe('specify its Linear project');
    expect(tr.pipeline).toEqual({ exploring: 3, implementing: 1, ready: 0 });
  });

  it('the newest ticket_state wins, and all tickets done asks for readiness evidence', () => {
    const s = withEntries(linked(), ...['DRE-21', 'DRE-22', 'DRE-23', 'DRE-24'].flatMap((id, i) => [
      rep(`E-${i}a`, st(id, 'prog', 'In Progress', 'started')),
      rep(`E-${i}b`, st(id, 'done', 'Done', 'completed')),
    ]));
    const flow = selectBetTracker(s, 'B-SAT')!.rows.find((r) => r.id === 'D-FLOW')!;
    expect([flow.done, flow.total, flow.next]).toEqual([4, 4, 'all tickets done: show readiness evidence']);
  });

  it('a ticket /org-sync found in a row\'s project but not linked shows as unlinked until it is linked', () => {
    const ctx = (ticket: string, project: string): Report => ({ kind: 'context', text: `Linear ticket ${ticket} is in … but not linked yet`, refs: [{ label: ticket, uri: `https://linear.app/daren-dream/issue/${ticket}/x` }] });
    const s = withEntries(linked(), rep('E-9', ctx('DRE-30', 'P-DRE-2'), bm, 'linear-discovered:P-DRE-2:DRE-30'), rep('E-10', ctx('DRE-31', 'P-DRE-3'), bm, 'linear-discovered:P-DRE-3:DRE-31'));
    const tr = selectBetTracker(s, 'B-SAT')!;
    expect(tr.rows.find((r) => r.id === 'D-FLOW')!.unlinked).toEqual([{ ticketId: 'DRE-30', reportId: 'E-9', uri: 'https://linear.app/daren-dream/issue/DRE-30/x' }]);
    expect(tr.explore.unlinked.map((u) => u.ticketId)).toEqual(['DRE-31']);
    const after = { ...s, deliverables: s.deliverables.map((d) => (d.id === 'D-FLOW' ? { ...d, tickets: [...d.tickets, t('DRE-30')] } : d)) };
    expect(selectBetTracker(after, 'B-SAT')!.rows.find((r) => r.id === 'D-FLOW')!.unlinked).toEqual([]);
  });

  it('after explore, a row without its one-liner is a gap', () => {
    const s = linked();
    s.bets = s.bets.map((b) => (b.id === 'B-SAT' ? { ...b, phase: 'execute' as const } : b));
    expect(selectBetTracker(s, 'B-SAT')!.gaps).toEqual(['one-liner missing: D-COMM, D-CTA']);
  });

  it('ticketProgress: canceled and duplicate leave the total; unobserved counts as not done', () => {
    const v = (type: TicketState['type'] | null) => ({ ...t('X'), latest: type ? { id: 'X', stateId: type, name: type, type, updatedAt: null } : null, latestReportId: null, latestSeq: null, reportPending: false, workReportMissing: false });
    expect(ticketProgress([v('completed'), v('duplicate'), v('canceled'), v('started'), v(null)])).toEqual({ done: 1, total: 3 });
    expect(ticketProgress([])).toEqual({ done: 0, total: 0 });
  });
});
