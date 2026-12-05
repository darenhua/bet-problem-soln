import { describe, expect, it } from 'vitest';
import seed from '../../examples/seed-state.json';
import type { Binding, Entry, EntryData, Observation, Report, State, TicketState } from './types';
import { State as StateSchema } from './types';
import {
  ROLE_SKILLS, diffValueText, isMeaningfulTransition, renderStartPrompt, selectBetDiff, selectBetView, selectBets, selectDiff, selectFollowups, selectPending, selectTree,
} from './select';

const WS = '/abs/workspace/organizer-v3';
const base = (): State => StateSchema.parse(structuredClone(seed));

/** Builds a state with entries appended in order; seq = position + 1. */
function withEntries(state: State, ...items: { id: string; data: EntryData; scope?: Entry['scope'] }[]): State {
  const start = state.entries.length;
  const entries = items.map((it, i) => ({ id: it.id, seq: start + i + 1, at: `2026-12-05T10:${String(start + i).padStart(2, '0')}:00Z`, scope: it.scope ?? {}, actor: 'test', data: it.data }));
  return { ...state, revision: state.revision + entries.length, entries: [...state.entries, ...entries] };
}
const exec = (betId = 'B-SAT', deliverableId = 'D-FLOW'): Binding => ({ sessionId: 's-exec', role: 'execution', betId, deliverableId });
const report = (id: string, payload: Report, from: Binding = exec(), scope: Entry['scope'] = { betId: from.betId, deliverableId: from.deliverableId }) =>
  ({ id, scope, data: { kind: 'report' as const, from, payload } });
const ack = (id: string, reportId: string, disposition: 'applied' | 'recorded' | 'needs_followup' = 'applied', summary = 'ok') =>
  ({ id, data: { kind: 'ack' as const, reportId, disposition, summary } });
const ts = (ticket: string, stateId: string, name: string, type: TicketState['type'], before: TicketState | null = null): Report =>
  ({ kind: 'ticket_state', before, after: { id: ticket, stateId, name, type, updatedAt: '2026-12-05T10:30:00Z' } });
const work = (ticketIds: string[], accomplished = 'Did it', blockers: string[] = []): Report =>
  ({ kind: 'work', ticketIds, accomplished, artifacts: [], checks: [], discoveries: [], blockers, suggestedNext: '' });
const obs = (id: string, runId: string, value: Observation, supersedesId?: string) =>
  ({ id, data: { kind: 'observation' as const, runId, value, provenance: 'observed' as const, sourceExcerpt: 'x', refs: [], ...(supersedesId ? { supersedesId } : {}) } });

/** Seed with a ticket linked to D-FLOW. */
function withTicket(): State {
  const s = base();
  s.deliverables = s.deliverables.map((d) => (d.id === 'D-FLOW' ? { ...d, status: 'implementing', linearProject: { id: 'P-DRE-9', url: 'https://linear.app/dream/project/p-dre-9', name: 'Intent brief' }, tickets: [{ id: 'DRE-7', url: 'https://linear.app/dream/issue/DRE-7', title: 'Intent brief prototype', nodeIds: ['F1'] }] } : d));
  return s;
}

const run = (id: string, betId = 'B-SAT', planVersion = 1) => ({
  id,
  scope: { betId },
  data: {
    kind: 'run' as const, mode: 'internal' as const, participant: 'peer-1', context: 'early demo', occurredAt: '2026-12-05T11:00:00Z',
    snapshot: { betId, planVersion, hypothesis: 'h', claim: 'c', protocol: { task: 't', baseline: 'b', successCriterion: 's', questions: [], metrics: [] }, targetNodeId: 'G1', scopeNodeIds: ['G1'], deliverables: [] },
  },
});

describe('selectTree', () => {
  it('lists every node in hierarchy order with depth and child IDs', () => {
    const rows = selectTree(base());
    expect(rows.map((r) => r.node.id)).toEqual(['G1', 'P1', 'F1', 'P2', 'F2', 'P3', 'S1', 'C1', 'P4']);
    expect(rows.length).toBe(seed.nodes.length);
    const g1 = rows[0];
    expect(g1.depth).toBe(0);
    expect(g1.childIds).toEqual(['P1', 'P2', 'P3', 'P4']);
    expect(rows.find((r) => r.node.id === 'C1')!.depth).toBe(3);
  });

  it('links all three concurrent bets directly and through ancestors', () => {
    const rows = selectTree(base());
    const p1 = rows.find((r) => r.node.id === 'P1')!;
    expect(p1.directBets.map((b) => [b.betId, b.relation])).toEqual([['B-SAT', 'scope'], ['B-QUEST', 'target']]);
    const g1 = rows.find((r) => r.node.id === 'G1')!;
    expect(g1.directBets.map((b) => b.betId)).toEqual(['B-SAT']);
    // C1 is in no bet's scope; it inherits B-SAT through S1/P3/G1.
    const c1 = rows.find((r) => r.node.id === 'C1')!;
    expect(c1.directBets).toEqual([]);
    expect(c1.ancestorBets.map((b) => b.betId)).toEqual(['B-SAT']);
    const f2 = rows.find((r) => r.node.id === 'F2')!;
    expect(f2.ancestorBets.map((b) => b.betId)).toEqual([]); // B-SAT and B-STORY are already direct
    expect(f2.directBets.map((b) => b.betId).sort()).toEqual(['B-SAT', 'B-STORY']);
  });

  it('resolves dependencies with titles, dependents and evidence snippets', () => {
    let s = base();
    s = withEntries(s, { id: 'E-ART', data: { kind: 'artifact', label: 'Brief v1', approach: 'rough', refs: [{ label: 'proto', uri: 'file:///tmp/p.html' }] } });
    s.nodes = s.nodes.map((n) => (n.id === 'F1' ? { ...n, evidenceIds: ['E-ART', 'E-GONE'] } : n));
    const rows = selectTree(s);
    const f2 = rows.find((r) => r.node.id === 'F2')!;
    expect(f2.dependencies).toEqual([{ id: 'F1', title: 'Turn rant into a usable intent brief' }]);
    const f1 = rows.find((r) => r.node.id === 'F1')!;
    expect(f1.dependents).toEqual([{ id: 'F2', title: 'Draft, review, and revise' }]);
    expect(f1.evidence[0]).toMatchObject({ id: 'E-ART', missing: false });
    expect(f1.evidence[0].snippet).toContain('Brief v1');
    expect(f1.evidence[1]).toMatchObject({ id: 'E-GONE', missing: true });
  });

  it('keeps retired branches and orphaned nodes', () => {
    const s = base();
    s.nodes = s.nodes.map((n) => (n.id === 'P3' ? { ...n, stage: 'retired' as const } : n));
    s.nodes.push({ ...s.nodes[1], id: 'X1', parentId: 'MISSING', title: 'Orphan' });
    const rows = selectTree(s);
    expect(rows.map((r) => r.node.id)).toContain('S1');
    expect(rows.find((r) => r.node.id === 'P3')!.stage).toBe('retired');
    expect(rows.find((r) => r.node.id === 'X1')!.depth).toBe(0);
    expect(rows.length).toBe(10);
  });
});

describe('selectPending / selectFollowups', () => {
  it('pending = reports with no ack, oldest first; needs_followup counts as acked but surfaces as a follow-up', () => {
    const s = withEntries(withTicket(),
      report('R1', work(['DRE-7'])),
      report('R2', { kind: 'context', text: 'later', refs: [] }),
      report('R3', { kind: 'context', text: 'incomplete', refs: [] }),
      ack('A1', 'R2'),
      ack('A3', 'R3', 'needs_followup', 'which participant?'),
      report('R4', { kind: 'context', text: 'newest', refs: [] }),
    );
    expect(selectPending(s).map((r) => r.id)).toEqual(['R1', 'R4']);
    const f = selectFollowups(s);
    expect(f.map((x) => x.report.id)).toEqual(['R3']);
    expect(f[0].ack.data.summary).toBe('which participant?');
  });

  it('a later applied ack resolves a follow-up', () => {
    const s = withEntries(base(), report('R1', { kind: 'context', text: 'x', refs: [] }), ack('A1', 'R1', 'needs_followup'), ack('A2', 'R1', 'applied'));
    expect(selectFollowups(s)).toEqual([]);
    expect(selectPending(s)).toEqual([]);
  });

  it('sorts by seq even when entries are stored out of order', () => {
    const s = withEntries(base(), report('R1', { kind: 'context', text: 'a', refs: [] }), report('R2', { kind: 'context', text: 'b', refs: [] }));
    s.entries.reverse();
    expect(selectPending(s).map((r) => r.id)).toEqual(['R1', 'R2']);
  });
});

describe('selectBets', () => {
  it('returns all three concurrent bets with kind, phase, scope titles and readiness', () => {
    const bets = selectBets(base(), 'all');
    expect(bets.map((b) => b.id)).toEqual(['B-SAT', 'B-QUEST', 'B-STORY']);
    const sat = bets[0];
    expect(sat.kind).toBe('outcome');
    expect(sat.readiness).toEqual({ total: 4, exploring: 4, implementing: 0, ready: 0 });
    expect(sat.scope[1]).toEqual({ id: 'P1', title: 'Clarify intent with low effort' });
    const q = bets[1];
    expect(q.parentBetId).toBe('B-SAT');
    expect(q.supportsDeliverableId).toBe('D-FLOW');
  });

  it('filters active / closed', () => {
    const s = base();
    s.bets = s.bets.map((b) => (b.id === 'B-STORY' ? { ...b, phase: 'closed' as const } : b));
    expect(selectBets(s, 'active').map((b) => b.id)).toEqual(['B-SAT', 'B-QUEST']);
    expect(selectBets(s, 'closed').map((b) => b.id)).toEqual(['B-STORY']);
  });

  it('blockers include needs_followup reports, missing work reports and reported blockers', () => {
    const s = withEntries(withTicket(),
      report('R1', ts('DRE-7', 'st-prog', 'In Progress', 'started')),
      report('R2', { kind: 'context', text: 'unclear', refs: [] }, { sessionId: 'bm', role: 'bet-manager', betId: 'B-SAT' }, { betId: 'B-SAT' }),
      ack('A2', 'R2', 'needs_followup', 'missing participant'),
      report('R3', work([], 'set up', ['no peer yet']), exec('B-SAT', 'D-PERSON')),
    );
    const sat = selectBets(s).find((b) => b.id === 'B-SAT')!;
    expect(sat.blockers.some((b) => b.startsWith('needs follow-up: report R2'))).toBe(true);
    expect(sat.blockers).toContain('work report missing: DRE-7 (D-FLOW)');
    expect(sat.blockers.some((b) => b.includes('no peer yet'))).toBe(true);
    expect(sat.pendingCount).toBe(2); // R1, R3
    expect(selectBets(s).find((b) => b.id === 'B-QUEST')!.blockers).toEqual([]);
  });
});

describe('selectBetView', () => {
  it('returns null for an unknown bet', () => {
    expect(selectBetView(base(), 'NOPE')).toBeNull();
  });

  it('shows deliverable rows with current spec and support bets in both directions', () => {
    const v = selectBetView(base(), 'B-SAT')!;
    expect(v.deliverables.map((d) => d.deliverable.id)).toEqual(['D-PERSON', 'D-COMM', 'D-FLOW', 'D-CTA']);
    expect(v.deliverables[2].summary).toContain('Rant → Questions');
    expect(v.supportBets.map((b) => [b.id, b.deliverableId])).toEqual([['B-QUEST', 'D-FLOW'], ['B-STORY', 'D-COMM']]);
    expect(v.deliverables[2].supportBets.map((b) => b.id)).toEqual(['B-QUEST']);
    expect(v.parentBet).toBeNull();
    const q = selectBetView(base(), 'B-QUEST')!;
    expect(q.parentBet).toEqual({ id: 'B-SAT', title: 'Saturday writing-agent outcome', deliverableId: 'D-FLOW' });
  });

  it('shows the latest observed ticket state even before it is acked', () => {
    const s = withEntries(withTicket(),
      report('R1', ts('DRE-7', 'st-todo', 'Todo', 'unstarted')),
      ack('A1', 'R1'),
      report('R2', ts('DRE-7', 'st-done', 'Done', 'completed', { id: 'DRE-7', stateId: 'st-todo', name: 'Todo', type: 'unstarted', updatedAt: null })),
    );
    const t = selectBetView(s, 'B-SAT')!.deliverables[2].tickets[0];
    expect(t.latest).toMatchObject({ name: 'Done', type: 'completed' });
    expect(t.latestReportId).toBe('R2');
    expect(t.reportPending).toBe(true);
    expect(t.workReportMissing).toBe(true);
    expect(t.url).toBe('https://linear.app/dream/issue/DRE-7');
  });

  it('work report missing clears only with a later work report naming the ticket', () => {
    const before = withEntries(withTicket(), report('W0', work(['DRE-7'])), report('R1', ts('DRE-7', 'st-prog', 'In Progress', 'started')), report('W1', work(['DRE-99'])));
    expect(selectBetView(before, 'B-SAT')!.deliverables[2].tickets[0].workReportMissing).toBe(true);
    const after = withEntries(before, report('W2', work(['DRE-7'])));
    expect(selectBetView(after, 'B-SAT')!.deliverables[2].tickets[0].workReportMissing).toBe(false);
    // a first observation that lands in backlog/unstarted does not demand a work report (the mod does not ask)
    const unstarted = withEntries(withTicket(), report('R1', ts('DRE-7', 'st-b', 'Backlog', 'backlog')));
    expect(selectBetView(unstarted, 'B-SAT')!.deliverables[2].tickets[0].workReportMissing).toBe(false);
  });

  describe('work report missing follows the mod rule (execution session, state type changes)', () => {
    const st = (stateId: string, name: string, type: TicketState['type']): TicketState => ({ id: 'DRE-7', stateId, name, type, updatedAt: null });
    const missing = (s: State) => selectBetView(s, 'B-SAT')!.deliverables[2].tickets[0].workReportMissing;
    const todo = st('st-todo', 'Todo', 'unstarted');
    const prog = st('st-prog', 'In Progress', 'started');
    const done = st('st-done', 'Done', 'completed');

    it('flags a canceled transition', () => {
      expect(missing(withEntries(withTicket(), report('R1', ts('DRE-7', 'st-c', 'Canceled', 'canceled', prog))))).toBe(true);
      expect(missing(withEntries(withTicket(), report('R1', ts('DRE-7', 'st-c', 'Canceled', 'canceled'))))).toBe(true); // first observation
    });

    it('flags a duplicate transition', () => {
      expect(missing(withEntries(withTicket(), report('R1', ts('DRE-7', 'st-dup', 'Duplicate', 'duplicate', todo))))).toBe(true);
    });

    it('flags reopening Done → Todo, and a work report from the same session clears it', () => {
      const s = withEntries(withTicket(), report('R1', ts('DRE-7', 'st-done', 'Done', 'completed', prog)), report('W1', work(['DRE-7'])), report('R2', ts('DRE-7', 'st-todo', 'Todo', 'unstarted', done)));
      expect(missing(s)).toBe(true); // W1 answered R1, not the reopening
      expect(missing(withEntries(s, report('W2', work([], 'reopened: acceptance check failed'))))).toBe(false); // /org-report shape, same session
    });

    it('does not flag a bet-manager transition', () => {
      const bm: Binding = { sessionId: 's-bm', role: 'bet-manager', betId: 'B-SAT' };
      const s = withEntries(withTicket(), report('R1', ts('DRE-7', 'st-done', 'Done', 'completed', prog), bm, { betId: 'B-SAT' }));
      expect(selectBetView(s, 'B-SAT')!.deliverables[2].tickets[0].latest?.type).toBe('completed');
      expect(missing(s)).toBe(false);
      // a later bet-manager transition does not hide an earlier unanswered execution one
      const mixed = withEntries(withTicket(), report('R1', ts('DRE-7', 'st-done', 'Done', 'completed', prog)), report('R2', ts('DRE-7', 'st-c', 'Canceled', 'canceled', done), bm, { betId: 'B-SAT' }));
      expect(missing(mixed)).toBe(true);
    });

    it('does not flag a move within one state type, or to an unknown state', () => {
      expect(missing(withEntries(withTicket(), report('R1', ts('DRE-7', 'st-review', 'In Review', 'started', prog))))).toBe(false);
      expect(missing(withEntries(withTicket(), report('R1', ts('DRE-7', 'st-x', '?', 'unknown', prog))))).toBe(false);
    });

    it('a work report from another session and deliverable only clears it when it names the ticket', () => {
      const other: Binding = { sessionId: 's-other', role: 'execution', betId: 'B-SAT', deliverableId: 'D-PERSON' };
      const s = withEntries(withTicket(), report('R1', ts('DRE-7', 'st-done', 'Done', 'completed', prog)), report('W1', work([]), other));
      expect(missing(s)).toBe(true);
      expect(missing(withEntries(s, report('W2', work(['DRE-7']), other)))).toBe(false);
      // same deliverable, different session, no ticket named: answers it
      const sameDeliverable: Binding = { sessionId: 's-exec-2', role: 'execution', betId: 'B-SAT', deliverableId: 'D-FLOW' };
      expect(missing(withEntries(s, report('W3', work([]), sameDeliverable)))).toBe(false);
    });

    it('isMeaningfulTransition mirrors the mod classifier', () => {
      expect(isMeaningfulTransition(null, prog)).toBe(true);
      expect(isMeaningfulTransition(null, todo)).toBe(false);
      expect(isMeaningfulTransition(todo, prog)).toBe(true);
      expect(isMeaningfulTransition(prog, prog)).toBe(false);
      expect(isMeaningfulTransition(st('st-bl', 'Backlog', 'backlog'), todo)).toBe(true); // type changes
      expect(isMeaningfulTransition(st('st-u', '?', 'unknown'), todo)).toBe(false);
      expect(isMeaningfulTransition(st('st-u', '?', 'unknown'), done)).toBe(true);
      expect(isMeaningfulTransition(done, st('st-done2', 'Released', 'completed'))).toBe(false);
    });
  });

  it('tracks artifact timeline with supersession, adoption and reviews', () => {
    const s0 = withEntries(base(),
      { id: 'ART1', scope: { betId: 'B-QUEST', deliverableId: 'D-QUEST' }, data: { kind: 'artifact', label: 'Questions v1', approach: 'fixed', refs: [] } },
      { id: 'REV1', scope: { betId: 'B-QUEST' }, data: { kind: 'artifact_review', artifactId: 'ART1', observations: 'too many', decision: 'revise', nextChange: 'cut' } },
      { id: 'ART2', scope: { betId: 'B-QUEST', deliverableId: 'D-QUEST' }, data: { kind: 'artifact', label: 'Questions v2', approach: 'consequential', refs: [], supersedesId: 'ART1' } },
      { id: 'ART-OTHER', scope: { betId: 'B-STORY' }, data: { kind: 'artifact', label: 'Script', approach: 'x', refs: [] } },
    );
    const q = selectBetView(s0, 'B-QUEST')!;
    expect(q.artifacts.map((a) => a.entry.id)).toEqual(['ART1', 'ART2']);
    expect(q.artifacts[0].supersededById).toBe('ART2');
    expect(q.artifacts[0].reviews.map((r) => r.id)).toEqual(['REV1']);
    expect(q.artifacts[1].supersedesId).toBe('ART1');
    // explicit adoption by B-SAT's D-FLOW brings the artifact into the parent bet's view
    s0.deliverables = s0.deliverables.map((d) => (d.id === 'D-FLOW' ? { ...d, selectedArtifactIds: ['ART2'] } : d));
    const sat = selectBetView(s0, 'B-SAT')!;
    expect(sat.artifacts.find((a) => a.entry.id === 'ART2')!.selectedBy).toEqual(['D-FLOW']);
    expect(sat.deliverables[2].selectedArtifacts).toEqual([{ id: 'ART2', label: 'Questions v2' }]);
    expect(sat.artifacts.map((a) => a.entry.id)).not.toContain('ART-OTHER');
  });

  it('keeps superseded observations, marked, grouped by kind under their frozen run', () => {
    const s = withEntries(base(),
      run('RUN1'),
      obs('O1', 'RUN1', { kind: 'metric', metricId: 'M1', value: 12, baselineValue: null, note: '' }),
      obs('O2', 'RUN1', { kind: 'wow', text: 'smiled', observedBehavior: 'reread draft' }),
      obs('O3', 'RUN1', { kind: 'metric', metricId: 'M1', value: 14, baselineValue: null, note: 'corrected' }, 'O1'),
      run('RUN-OTHER', 'B-QUEST'),
    );
    const v = selectBetView(s, 'B-SAT')!;
    expect(v.runs.map((r) => r.entry.id)).toEqual(['RUN1']);
    const r = v.runs[0];
    expect(r.observations.map((o) => o.entry.id)).toEqual(['O1', 'O2', 'O3']);
    expect(r.byKind.metric!.map((o) => [o.entry.id, o.supersededById])).toEqual([['O1', 'O3'], ['O3', null]]);
    expect(r.byKind.wow!.length).toBe(1);
  });

  it('scopes pending reports, follow-ups and the proposed review to the bet', () => {
    const rv: Report = { kind: 'review', recommendation: { verdict: 'inconclusive', summary: 'one peer', limitations: 'n=1', evidenceIds: ['O1'], nextBetContext: 'Try again' }, basedOnRunIds: ['RUN1'] };
    const s = withEntries(base(),
      report('R-SAT', rv, { sessionId: 'rv', role: 'reviewer', betId: 'B-SAT' }, { betId: 'B-SAT' }),
      report('R-Q', { kind: 'context', text: 'q', refs: [] }, { sessionId: 'bm', role: 'bet-manager', betId: 'B-QUEST' }, { betId: 'B-QUEST' }),
    );
    const v = selectBetView(s, 'B-SAT')!;
    expect(v.pending.map((r) => r.id)).toEqual(['R-SAT']);
    expect(v.proposedReview!.id).toBe('R-SAT');
    expect(selectBetView(s, 'B-QUEST')!.pending.map((r) => r.id)).toEqual(['R-Q']);
  });

  it('exposes the stored review with resolved evidence', () => {
    const s = withEntries(base(), run('RUN1'), obs('O1', 'RUN1', { kind: 'other', text: 'note' }));
    s.bets = s.bets.map((b) => (b.id === 'B-STORY' ? { ...b, phase: 'closed' as const, review: { verdict: 'supported' as const, summary: 's', limitations: 'l', evidenceIds: ['O1', 'NOPE'], nextBetContext: 'next' } } : b));
    const v = selectBetView(s, 'B-STORY')!;
    expect(v.review!.verdict).toBe('supported');
    expect(v.reviewEvidence.map((e) => e.missing)).toEqual([false, true]);
  });
});

describe('selectDiff', () => {
  const change = (id: string, entity: 'node' | 'bet' | 'deliverable', entityId: string, before: unknown, after: unknown, reason = 'r', sourceIds: string[] = []) =>
    ({ id, data: { kind: 'change' as const, entity, entityId, before, after, reason, sourceIds } });

  function diffState() {
    const s = base();
    const p1 = s.nodes.find((n) => n.id === 'P1')!;
    const sat = s.bets[0];
    return withEntries(s,
      change('C1', 'node', 'P1', p1, { ...p1, context: 'v1' }, 'first', ['R1']),                     // seq 1
      change('C2', 'node', 'P1', { ...p1, context: 'v1' }, { ...p1, context: 'v2', stage: 'supported' }, 'second', ['R2']), // seq 2
      change('C3', 'bet', 'B-SAT', sat, { ...sat, nextAction: 'bookkeeping only', planVersion: 2 }),   // seq 3: ignored
      change('C4', 'deliverable', 'D-FLOW', s.deliverables[2], { ...s.deliverables[2], status: 'implementing' }), // seq 4
      run('RUN1'),                                                                                      // seq 5
      obs('O1', 'RUN1', { kind: 'other', text: 'x' }),                                                  // seq 6
      change('C7', 'node', 'NEW', null, { ...p1, id: 'NEW', parentId: 'F1', title: 'New flow', candidateSolution: '' }, 'created', ['R3']), // seq 7
      change('C8', 'node', 'G9', null, { ...p1, id: 'G9', parentId: null, title: 'Other root' }),      // seq 8, other root
    );
  }

  it('groups material changes by entity with reason and sources, ignoring bookkeeping', () => {
    const s = diffState();
    s.nodes.push({ ...s.nodes[1], id: 'NEW', parentId: 'F1', title: 'New flow' });
    s.nodes.push({ ...s.nodes[0], id: 'G9', parentId: null, title: 'Other root' });
    const d = selectDiff(s, 'G1', 0);
    expect(d.groups.map((g) => `${g.entity}:${g.entityId}`)).toEqual(['node:P1', 'deliverable:D-FLOW', 'node:NEW']);
    const p1 = d.groups[0];
    expect(p1.changes.map((c) => c.seq)).toEqual([1, 2]);
    expect(p1.changes[1].fields).toEqual([{ field: 'context', before: 'v1', after: 'v2' }, { field: 'stage', before: 'framed', after: 'supported' }]);
    expect(p1.changes[1].sourceIds).toEqual(['R2']);
    expect(p1.changes[1].reason).toBe('second');
    const created = d.groups[2].changes[0];
    expect(created.created).toBe(true);
    expect(created.fields.map((f) => f.field)).toContain('title');
    expect(created.fields.map((f) => f.field)).not.toContain('candidateSolution'); // empty on creation
    expect(d.results.map((e) => e.id)).toEqual(['RUN1', 'O1']);
  });

  it('respects window bounds: fromSeq exclusive, toSeq inclusive', () => {
    const s = diffState();
    const d = selectDiff(s, 'G1', 1, 5);
    expect(d.groups.map((g) => g.entityId)).toEqual(['P1', 'D-FLOW']);
    expect(d.groups[0].changes.map((c) => c.seq)).toEqual([2]);
    expect(d.results.map((e) => e.id)).toEqual(['RUN1']);
    expect(selectDiff(s, 'G1', 8).groups).toEqual([]);
  });

  it('selectBetDiff: from the bet\'s creating batch to now; a closed bet stops at the batch that closed it', () => {
    const s = base();
    const sat = s.bets.find((b) => b.id === 'B-SAT')!;
    const p1 = s.nodes.find((n) => n.id === 'P1')!;
    const at = (n: number) => `2026-12-05T12:${String(n).padStart(2, '0')}:00Z`;
    const entries: Entry[] = [
      { id: 'C1', seq: 1, at: at(1), scope: {}, actor: 'tm', data: { kind: 'change', entity: 'node', entityId: 'P1', before: p1, after: { ...p1, context: 'before the bet' }, reason: 'old', sourceIds: [] } },
      { id: 'C2', seq: 2, at: at(2), scope: {}, actor: 'tm', data: { kind: 'change', entity: 'bet', entityId: 'B-SAT', before: null, after: sat, reason: 'commit bet', sourceIds: [] } },
      { id: 'R3', seq: 3, at: at(3), scope: { betId: 'B-SAT' }, actor: 'rv', data: { kind: 'report', from: { sessionId: 'rv', role: 'reviewer', betId: 'B-SAT' }, payload: { kind: 'context', text: 'learned', refs: [] } } },
      { id: 'C4', seq: 4, at: at(4), scope: {}, actor: 'tm', data: { kind: 'change', entity: 'node', entityId: 'P1', before: { ...p1, context: 'before the bet' }, after: { ...p1, context: 'learned', stage: 'supported' }, reason: 'reconcile', sourceIds: ['R3'] } },
      { id: 'C5', seq: 5, at: at(5), scope: {}, actor: 'tm', data: { kind: 'change', entity: 'bet', entityId: 'B-SAT', before: sat, after: { ...sat, phase: 'closed' }, reason: 'close', sourceIds: ['R3'] } },
      { id: 'C6', seq: 6, at: at(5), scope: {}, actor: 'tm', data: { kind: 'change', entity: 'node', entityId: 'P2', before: s.nodes.find((n) => n.id === 'P2'), after: { ...s.nodes.find((n) => n.id === 'P2')!, context: 'same batch as close' }, reason: 'close batch', sourceIds: [] } },
      { id: 'C7', seq: 7, at: at(7), scope: {}, actor: 'tm', data: { kind: 'change', entity: 'node', entityId: 'P1', before: p1, after: { ...p1, context: 'after close' }, reason: 'later', sourceIds: [] } },
    ];
    const open = { ...s, bets: s.bets.map((b) => (b.id === 'B-SAT' ? { ...b, startSeq: 2 } : b)), entries };
    const d = selectBetDiff(open, 'B-SAT')!;
    expect(d.fromSeq).toBe(1);
    expect(d.toSeq).toBeNull();
    expect(d.closed).toBe(false);
    expect(d.groups.find((g) => g.entityId === 'P1')!.changes.map((c) => c.entryId)).toEqual(['C4', 'C7']); // C1 predates the bet
    expect(d.groups.find((g) => g.entityId === 'B-SAT')!.changes[0].created).toBe(true);
    expect(d.fromThisBet).toEqual(expect.arrayContaining(['C2', 'C4', 'C5']));
    expect(d.fromThisBet).not.toContain('C7');

    const closed = { ...open, bets: open.bets.map((b) => (b.id === 'B-SAT' ? { ...b, phase: 'closed' as const } : b)) };
    const h = selectBetDiff(closed, 'B-SAT')!;
    expect(h.closed).toBe(true);
    expect(h.toSeq).toBe(6); // the closing batch includes C6
    expect(h.groups.flatMap((g) => g.changes.map((c) => c.entryId)).sort()).toEqual(['C2', 'C4', 'C5', 'C6']);
    expect(selectBetDiff(closed, 'NOPE')).toBeNull();
  });

  it('diffValueText renders untyped field values compactly', () => {
    expect(diffValueText(null)).toBe('—');
    expect(diffValueText(['P1', 'P2'])).toBe('P1, P2');
    expect(diffValueText({ verdict: 'supported', summary: 'it worked' })).toBe('supported — it worked');
    expect(diffValueText(base().deliverables[2].spec)).toContain('Rant → Questions');
    expect(diffValueText({ a: 1 })).toBe('{"a":1}');
  });

  it('scopes to the requested root', () => {
    const s = diffState();
    s.nodes.push({ ...s.nodes[0], id: 'G9', parentId: null, title: 'Other root' });
    const d = selectDiff(s, 'G9', 0);
    expect(d.groups.map((g) => g.entityId)).toEqual(['G9']);
    expect(d.results).toEqual([]);
  });
});

describe('renderStartPrompt', () => {
  const s = withTicket();
  const allSkills = Object.values(ROLE_SKILLS).flat();

  it('tree-manager seed: path, attach line, all five skills', () => {
    const p = renderStartPrompt({ ...s, nodes: [], bets: [], deliverables: [] }, { role: 'tree-manager', workspacePath: WS });
    expect(p).toContain(`Workspace: ${WS}`);
    expect(p).toContain('(seed)');
    expect(p).toMatch(/the user types \/org-attach tree-manager --workspace \S+ as its own message/);
    expect(p).toContain(`cd ${WS} && bin/org read`); // no orgBin (an older server): the repo-relative fallback
    expect(p).toContain(`${WS}/.organizer/workspace.json`);
    for (const k of ROLE_SKILLS['tree-manager']) expect(p).toContain(k);
    for (const k of ROLE_SKILLS['bet-manager']) expect(p).not.toContain(k);
  });

  it('names the CLI by its absolute path and the workspace by --workspace (the workspace need not be the repo)', () => {
    const orgBin = '/opt/organizer/bin/org';
    const tm = renderStartPrompt(s, { role: 'tree-manager', purpose: 'reconcile', workspacePath: '/data/my ws', orgBin });
    expect(tm).toContain(`Read state: ${orgBin} read --workspace '/data/my ws'`);
    expect(tm).toContain(`Write: ${orgBin} apply <batch.json> --workspace '/data/my ws'`);
    expect(tm).toContain(`(${orgBin} pending --workspace '/data/my ws')`);
    const ex = renderStartPrompt(s, { role: 'execution', workspacePath: WS, orgBin, betId: 'B-QUEST' });
    expect(ex).toContain(`${orgBin} submit <report.json> --workspace ${WS}`);
    expect(ex).not.toMatch(/(^|[^/])bin\/org/);
  });

  it('tree-manager correction names the node', () => {
    const p = renderStartPrompt(s, { role: 'tree-manager', purpose: 'correction', workspacePath: WS, nodeId: 'F1' });
    expect(p).toContain('node F1 "Turn rant into a usable intent brief"');
    expect(p).toMatch(/the user types \/org-attach tree-manager --workspace \S+ as its own message/);
    expect(p).toContain('bin/org apply');
  });

  it('bet-manager new-bet asks for a new stable ID and loads bet skills', () => {
    const p = renderStartPrompt(s, { role: 'bet-manager', workspacePath: WS, nodeId: 'P2' });
    expect(p).toContain('(new-bet)');
    expect(p).toContain('/org-attach bet-manager <new-bet-id>');
    expect(p).toContain('targeting node P2');
    for (const k of ROLE_SKILLS['bet-manager']) expect(p).toContain(k);
    expect(p).toContain('bin/org submit');
  });

  it('bet-manager explore / refine-plan carry the bet ID', () => {
    const p = renderStartPrompt(s, { role: 'bet-manager', purpose: 'refine-plan', workspacePath: WS, betId: 'B-QUEST' });
    expect(p).toContain('/org-attach bet-manager B-QUEST');
    expect(p).toContain('bet B-QUEST "Compare question strategies"');
    expect(p).toContain('plan v1');
  });

  it('next-bet includes the latest nextBetContext', () => {
    const t = structuredClone(s);
    t.bets = t.bets.map((b) => (b.id === 'B-STORY' ? { ...b, phase: 'closed' as const, review: { verdict: 'supported' as const, summary: 's', limitations: 'l', evidenceIds: [], nextBetContext: 'HANDOFF: try a live demo with two peers' } } : b));
    const fromBet = renderStartPrompt(t, { role: 'bet-manager', purpose: 'next-bet', workspacePath: WS, betId: 'B-STORY' });
    expect(fromBet).toContain('HANDOFF: try a live demo with two peers');
    const latest = renderStartPrompt(t, { role: 'bet-manager', purpose: 'next-bet', workspacePath: WS });
    expect(latest).toContain('HANDOFF: try a live demo with two peers');
    expect(latest).toContain('/org-attach bet-manager <new-bet-id>');
  });

  it('execution: spec, acceptance, ticket links, deliverable ID, no skills', () => {
    const p = renderStartPrompt(s, { role: 'execution', workspacePath: WS, betId: 'B-SAT', deliverableId: 'D-FLOW' });
    expect(p).toContain('/org-attach execution B-SAT D-FLOW');
    expect(p).toContain('Rant → Questions → Writing');
    expect(p).toContain('- Representative task can complete; draft and revision visible.');
    expect(p).toContain('DRE-7 Intent brief prototype https://linear.app/dream/issue/DRE-7');
    expect(p).toContain('paste the relevant Linear links');
    expect(p).toContain(WS);
    for (const k of allSkills) expect(p).not.toContain(k);
    expect(p).not.toMatch(/Load skills/);
  });

  it('execution derives the bet from the deliverable; sync asks for /org-sync', () => {
    const p = renderStartPrompt(s, { role: 'execution', purpose: 'sync', workspacePath: WS, deliverableId: 'D-FLOW' });
    expect(p).toContain('/org-attach execution B-SAT D-FLOW');
    expect(p).toContain('/org-sync');
  });

  it('reviewer: bet ID, frozen runs, reviewer skills only', () => {
    const t = withEntries(s, run('RUN1'));
    const p = renderStartPrompt(t, { role: 'reviewer', workspacePath: WS, betId: 'B-SAT' });
    expect(p).toContain('/org-attach reviewer B-SAT');
    expect(p).toContain('Frozen runs: RUN1');
    expect(p).toContain('fill-results');
    expect(p).toContain('review-bet');
    expect(p).not.toContain('shape-bet');
    expect(p).not.toContain('seed-master-tree');
  });

  it('stays compact', () => {
    const p = renderStartPrompt(s, { role: 'execution', workspacePath: WS, deliverableId: 'D-FLOW' });
    expect(p.split('\n').length).toBeLessThan(20);
    expect(p.length).toBeLessThan(1600);
  });
});

describe('specSummary of a one-liner deliverable', () => {
  it('shows only written fields, never bare labels', async () => {
    const { specSummary } = await import('./select');
    expect(specSummary({ kind: 'communication', understand: '', feel: '', story: '', format: '' })).toBe('not specified yet');
    expect(specSummary({ kind: 'person', audience: '', candidate: '', outreach: '', sessionTime: null })).toBe('not specified yet');
    expect(specSummary({ kind: 'communication', understand: 'meaning kept', feel: '', story: '', format: 'demo' })).toBe('Understand: meaning kept; Format: demo');
  });
});
