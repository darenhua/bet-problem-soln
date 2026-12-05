import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyRequest, digest, reduce, snapshotRun, validate } from './reduce';
import { OrgError, State, WorkspaceDoc, emptyDoc, emptyState, type ApplyMeta, type ApplyRequest, type Binding, type Command, type Deliverable, type ProblemNode, type Report } from './types';

const SEED: State = State.parse(JSON.parse(readFileSync(new URL('../../examples/seed-state.json', import.meta.url), 'utf8')));
const TM: Binding = { sessionId: 'tm-1', role: 'tree-manager' };
const EXEC: Binding = { sessionId: 'ex-1', role: 'execution', betId: 'B-SAT', deliverableId: 'D-FLOW' };
const BM: Binding = { sessionId: 'bm-1', role: 'bet-manager', betId: 'B-SAT' };
const REV: Binding = { sessionId: 'rv-1', role: 'reviewer', betId: 'B-SAT' };

function metaGen(start = 0): ApplyMeta {
  let n = start;
  return { at: '2026-12-06T10:00:00.000Z', newId: p => `${p}-${++n}` };
}
let reqN = 0;
const req = (actor: Binding, commands: Command[], expectedRevision?: number): ApplyRequest => ({ actor, commands, requestId: `r-${++reqN}`, ...(expectedRevision !== undefined ? { expectedRevision } : {}) });
const run = (s: State, actor: Binding, commands: Command[], meta = metaGen(s.entries.length * 10 + 1000)) =>
  reduce(s, req(actor, commands, actor.role === 'tree-manager' ? s.revision : undefined), meta);
const expectOrg = (fn: () => unknown, code: OrgError['code']) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(OrgError);
    expect((e as OrgError).code).toBe(code);
    return e as OrgError;
  }
  throw new Error(`expected OrgError(${code})`);
};
const node = (id: string, parentId: string | null, extra: Partial<ProblemNode> = {}): ProblemNode => ({
  id, parentId, kind: parentId ? 'subproblem' : 'goal', title: id, problem: 'p', rationale: 'r', context: '', candidateSolution: '',
  dependsOnIds: [], criterion: 'c', verificationScope: 's', stage: 'open', evidenceIds: [], ...extra,
});
const submit = (payload: Report, scope = {}, dedupeKey?: string): Command => ({ type: 'submit', scope, payload, ...(dedupeKey ? { dedupeKey } : {}) });
const ctx = (text: string): Report => ({ kind: 'context', text, refs: [] });

describe('seed and tree invariants', () => {
  it('the shipped seed is valid with mixed node kinds and three concurrent bets', () => {
    expect(validate(SEED)).toEqual([]);
    expect(new Set(SEED.nodes.map(n => n.kind)).size).toBeGreaterThanOrEqual(4);
    expect(SEED.bets.filter(b => b.phase !== 'closed')).toHaveLength(3);
  });

  it('seeds a mixed tree into an empty workspace atomically, with change entries', () => {
    const { state, result } = run(emptyState(), TM, [
      { type: 'node.put', value: node('R', null), reason: 'seed', sourceIds: [] },
      { type: 'node.put', value: node('A', 'R', { kind: 'flow' }), reason: 'seed', sourceIds: [] },
      { type: 'node.put', value: node('B', 'A', { kind: 'component', dependsOnIds: ['C'] }), reason: 'seed', sourceIds: [] },
      { type: 'node.put', value: node('C', 'R', { kind: 'system' }), reason: 'seed', sourceIds: [] },
    ]);
    expect(result.revision).toBe(1);
    expect(state.nodes).toHaveLength(4);
    expect(state.entries.filter(e => e.data.kind === 'change')).toHaveLength(4);
    expect(validate(state)).toEqual([]);
  });

  it('rejects a parent cycle and a dangling reference, leaving state unchanged', () => {
    const s0 = run(emptyState(), TM, [
      { type: 'node.put', value: node('R', null), reason: 'seed', sourceIds: [] },
      { type: 'node.put', value: node('A', 'R'), reason: 'seed', sourceIds: [] },
      { type: 'node.put', value: node('B', 'A'), reason: 'seed', sourceIds: [] },
    ]).state;
    const snapshot = JSON.stringify(s0);
    const err = expectOrg(() => run(s0, TM, [{ type: 'node.put', value: node('A', 'B'), reason: 'bad', sourceIds: [] }]), 'invalid');
    expect(err.message + err.details.join()).toMatch(/cycle|root/);
    expectOrg(() => run(s0, TM, [{ type: 'node.put', value: node('X', 'NOPE'), reason: 'bad', sourceIds: [] }]), 'invalid');
    expect(JSON.stringify(s0)).toBe(snapshot);
  });

  it('rejects an explicit dependency cycle', () => {
    const s = SEED;
    const p3 = s.nodes.find(n => n.id === 'P3')!;
    const err = expectOrg(() => run(s, TM, [{ type: 'node.put', value: { ...p3, dependsOnIds: ['P4'] }, reason: 'loop', sourceIds: [] }]), 'invalid');
    expect(err.details.join()).toMatch(/dependency cycle/);
  });

  it('keeps root and identity stable across a move and a correction', () => {
    const f2 = SEED.nodes.find(n => n.id === 'F2')!;
    const moved = run(SEED, TM, [{ type: 'node.put', value: { ...f2, parentId: 'P1', title: 'Draft and revise (corrected)' }, reason: 'user correction: F2 belongs under P1', sourceIds: [] }]).state;
    expect(moved.nodes.find(n => n.id === 'F2')!.parentId).toBe('P1');
    expect(moved.nodes.map(n => n.id)).toEqual(SEED.nodes.map(n => n.id));
    const g1 = SEED.nodes.find(n => n.id === 'G1')!;
    expectOrg(() => run(SEED, TM, [{ type: 'node.put', value: { ...g1, parentId: 'P1' }, reason: 'x', sourceIds: [] }]), 'invalid');
  });

  it('rejects a move or dependency across roots (cross-root out of scope)', () => {
    const s = run(SEED, TM, [{ type: 'node.put', value: node('R2', null), reason: 'second root', sourceIds: [] }]).state;
    const f1 = s.nodes.find(n => n.id === 'F1')!;
    expectOrg(() => run(s, TM, [{ type: 'node.put', value: { ...f1, parentId: 'R2' }, reason: 'x', sourceIds: [] }]), 'invalid');
    expectOrg(() => run(s, TM, [{ type: 'node.put', value: { ...f1, dependsOnIds: ['R2'] }, reason: 'x', sourceIds: [] }]), 'invalid');
  });

  it('bet scope and evidence must refer to the same root', () => {
    const s = run(SEED, TM, [{ type: 'node.put', value: node('R2', null), reason: 'second root', sourceIds: [] }]).state;
    const bet = s.bets.find(b => b.id === 'B-QUEST')!;
    expectOrg(() => run(s, TM, [{ type: 'bet.put', value: { ...bet, scopeNodeIds: ['P1', 'R2'] }, reason: 'x', sourceIds: [] }]), 'invalid');
  });

  it('never promotes a parent because children are green; technical verification goes through an internal output-check run', () => {
    const s1 = run(SEED, TM, [{ type: 'run.freeze', betId: 'B-QUEST', expectedPlanVersion: 1, mode: 'internal', participant: 'fixture suite', context: 'deterministic checks' }]).state;
    const runId = s1.entries.at(-1)!.id;
    const s2 = run(s1, TM, [{ type: 'entry.add', scope: { betId: 'B-QUEST' }, data: { kind: 'observation', runId, value: { kind: 'output_check', text: 'criteria retrieved in 5/5 fixtures', passed: true }, provenance: 'measured', sourceExcerpt: 'vitest 5 passed', refs: [] } }]).state;
    const obsId = s2.entries.at(-1)!.id;
    const s3 = run(s2, TM, [{ type: 'node.put', value: { ...s2.nodes.find(n => n.id === 'C1')!, stage: 'verified', evidenceIds: [obsId] }, reason: 'deterministic checks', sourceIds: [obsId] }]).state;
    expect(s3.nodes.find(n => n.id === 'C1')!.stage).toBe('verified');
    expect(s3.nodes.find(n => n.id === 'S1')!.stage).toBe('framed'); // no cascade
    expectOrg(() => run(s3, TM, [{ type: 'node.put', value: { ...s3.nodes.find(n => n.id === 'S1')!, stage: 'verified' }, reason: 'children green', sourceIds: [] }]), 'invalid');
    // execution / context reports are progress, not evidence
    const s4 = run(s3, EXEC, [submit(ctx('tests pass'), { betId: 'B-SAT', deliverableId: 'D-FLOW' })]).state;
    const reportId = s4.entries.at(-1)!.id;
    expectOrg(() => run(s4, TM, [{ type: 'node.put', value: { ...s4.nodes.find(n => n.id === 'F1')!, stage: 'prototyped', evidenceIds: [reportId] }, reason: 'x', sourceIds: [] }]), 'invalid');
  });

  it('a non-root node cannot become a new root', () => {
    const c1 = SEED.nodes.find(n => n.id === 'C1')!;
    expectOrg(() => run(SEED, TM, [{ type: 'node.put', value: { ...c1, parentId: null }, reason: 'split', sourceIds: [] }]), 'invalid');
  });

  it('node evidence must come from the same root', () => {
    const s1 = run(SEED, TM, [
      { type: 'node.put', value: node('R2', null), reason: 'second root', sourceIds: [] },
      { type: 'entry.add', scope: { rootId: 'G1' }, data: { kind: 'artifact', label: 'a', approach: 'a', refs: [] } },
    ]).state;
    const art = s1.entries.find(e => e.data.kind === 'artifact')!.id;
    expectOrg(() => run(s1, TM, [{ type: 'node.put', value: { ...s1.nodes.find(n => n.id === 'R2')!, stage: 'prototyped', evidenceIds: [art] }, reason: 'x', sourceIds: [] }]), 'invalid');
  });
});

describe('bets', () => {
  const proposal = (id: string): { bet: State['bets'][number]; deliverables: Deliverable[] } => {
    const bet = { ...SEED.bets[0], id, title: `bet ${id}`, planVersion: 7, startSeq: 99 } as State['bets'][number];
    const deliverables = SEED.deliverables.filter(d => d.betId === 'B-SAT').map(d => ({ ...d, id: `${id}-${d.spec.kind}`, betId: id }));
    return { bet, deliverables };
  };

  it('applies an outcome bet with its four rows atomically; server assigns planVersion and startSeq', () => {
    const { bet, deliverables } = proposal('B-NEW');
    const s = run(SEED, TM, [{ type: 'bet.put', value: bet, reason: 'accepted proposal', sourceIds: [] }, ...deliverables.map(d => ({ type: 'deliverable.put' as const, value: d, reason: 'row', sourceIds: [] }))]).state;
    const b = s.bets.find(x => x.id === 'B-NEW')!;
    expect(b.planVersion).toBe(1);
    expect(b.startSeq).toBe(1);
    expect(s.deliverables.filter(d => d.betId === 'B-NEW')).toHaveLength(4);
  });

  it('rejects an outcome bet missing one of the four rows (whole batch)', () => {
    const { bet, deliverables } = proposal('B-NEW');
    expectOrg(() => run(SEED, TM, [{ type: 'bet.put', value: bet, reason: 'x', sourceIds: [] }, ...deliverables.slice(0, 3).map(d => ({ type: 'deliverable.put' as const, value: d, reason: 'row', sourceIds: [] }))]), 'invalid');
  });

  it('allows an output bet with one artifact row, overlapping scopes, and rejects a recursive support cycle', () => {
    const quest = SEED.bets.find(b => b.id === 'B-QUEST')!;
    const out = { ...quest, id: 'B-OUT2', supportsDeliverableId: 'D-QUEST' } as State['bets'][number];
    const row: Deliverable = { ...SEED.deliverables.find(d => d.id === 'D-QUEST')!, id: 'D-OUT2', betId: 'B-OUT2' };
    const s = run(SEED, TM, [{ type: 'bet.put', value: out, reason: 'support', sourceIds: [] }, { type: 'deliverable.put', value: row, reason: 'row', sourceIds: [] }]).state;
    expect(s.bets.filter(b => b.phase !== 'closed')).toHaveLength(4);
    const err = expectOrg(() => run(s, TM, [{ type: 'bet.put', value: { ...quest, supportsDeliverableId: 'D-OUT2' } as State['bets'][number], reason: 'cycle', sourceIds: [] }]), 'invalid');
    expect(err.details.join()).toMatch(/support cycle/);
  });

  it('1.8 rejects an output bet that supports a deliverable under a different root (cross-root support is out of scope)', () => {
    const quest = SEED.bets.find(b => b.id === 'B-QUEST')!;
    const outOnR2 = (supportsDeliverableId: string | null) =>
      ({ ...quest, id: 'B-R2', rootId: 'R2', targetNodeId: 'R2', scopeNodeIds: ['R2'], supportsDeliverableId }) as State['bets'][number];
    const row: Deliverable = { ...SEED.deliverables.find(d => d.id === 'D-QUEST')!, id: 'D-R2', betId: 'B-R2' };
    const batch = (supports: string | null): Command[] => [
      { type: 'node.put', value: node('R2', null), reason: 'second root', sourceIds: [] },
      { type: 'bet.put', value: outOnR2(supports), reason: 'output bet on R2', sourceIds: [] },
      { type: 'deliverable.put', value: row, reason: 'row', sourceIds: [] },
    ];
    // Control: the same bet on the second root applies when it supports nothing.
    const ok = run(SEED, TM, batch(null)).state;
    expect(validate(ok)).toEqual([]);
    // Supporting D-QUEST (B-QUEST, under G1) from a bet under R2 is rejected, in a new bet and in an edit.
    const e1 = expectOrg(() => run(SEED, TM, batch('D-QUEST')), 'invalid');
    expect(e1.details).toContain('output bet B-R2: cross-root support is out of scope');
    const e2 = expectOrg(() => run(ok, TM, [{ type: 'bet.put', value: outOnR2('D-QUEST'), reason: 'support across roots', sourceIds: [] }]), 'invalid');
    expect(e2.details).toContain('output bet B-R2: cross-root support is out of scope');
    expect(ok.bets.find(b => b.id === 'B-R2')).toMatchObject({ supportsDeliverableId: null });
  });

  it('bet kind and root are immutable', () => {
    const sat = SEED.bets.find(b => b.id === 'B-SAT')!;
    const { outcome: _o, ...rest } = sat as Extract<State['bets'][number], { kind: 'outcome' }>;
    const asOutput = { ...rest, kind: 'output', outputGoal: 'x', supportsDeliverableId: null } as State['bets'][number];
    const e1 = expectOrg(() => run(SEED, TM, [{ type: 'bet.put', value: asOutput, reason: 'x', sourceIds: [] }]), 'invalid');
    expect(e1.message).toMatch(/kind is immutable/);
    const e2 = expectOrg(() => run(SEED, TM, [{ type: 'bet.put', value: { ...sat, rootId: 'P1' }, reason: 'x', sourceIds: [] }]), 'invalid');
    expect(e2.message).toMatch(/rootId is immutable/);
  });

  it('startSeq is the seq of the first entry the creating batch writes, on a non-empty log', () => {
    const s1 = run(SEED, EXEC, [submit(ctx('a'), { betId: 'B-SAT', deliverableId: 'D-FLOW' })]).state;
    const quest = SEED.bets.find(b => b.id === 'B-QUEST')!;
    const s2 = run(s1, TM, [
      { type: 'bet.put', value: { ...quest, id: 'B-Z', supportsDeliverableId: null } as State['bets'][number], reason: 'new', sourceIds: [] },
      { type: 'deliverable.put', value: { ...SEED.deliverables.find(d => d.id === 'D-QUEST')!, id: 'D-Z', betId: 'B-Z' }, reason: 'row', sourceIds: [] },
    ]).state;
    expect(s2.bets.find(b => b.id === 'B-Z')!.startSeq).toBe(2);
    expect(s2.entries.find(e => e.seq === 2)!.data.kind).toBe('change');
  });

  it('startSeq is the batch\'s first entry even when bet.put follows other entry-writing commands', () => {
    const s1 = run(SEED, EXEC, [submit(ctx('a'), { betId: 'B-SAT', deliverableId: 'D-FLOW' })]).state;
    const quest = SEED.bets.find(b => b.id === 'B-QUEST')!;
    const s2 = run(s1, TM, [
      { type: 'node.put', value: { ...SEED.nodes.find(n => n.id === 'P1')!, context: 'edited first' }, reason: 'edit', sourceIds: [] },
      { type: 'bet.put', value: { ...quest, id: 'B-Y', supportsDeliverableId: null } as State['bets'][number], reason: 'new', sourceIds: [] },
      { type: 'deliverable.put', value: { ...SEED.deliverables.find(d => d.id === 'D-QUEST')!, id: 'D-Y', betId: 'B-Y' }, reason: 'row', sourceIds: [] },
    ]).state;
    const first = Math.min(...s2.entries.filter(e => e.seq > 1).map(e => e.seq));
    expect(s2.bets.find(b => b.id === 'B-Y')!.startSeq).toBe(first);
  });

  it('a closed bet must be reopened before its design changes or another run is frozen', () => {
    const quest = SEED.bets.find(b => b.id === 'B-QUEST')!;
    const review = { verdict: 'inconclusive' as const, summary: 's', limitations: 'l', evidenceIds: [], nextBetContext: 'n' };
    const s1 = run(SEED, TM, [{ type: 'bet.put', value: { ...quest, phase: 'closed', review }, reason: 'close', sourceIds: [] }]).state;
    const closed = s1.bets.find(b => b.id === 'B-QUEST')!;
    expectOrg(() => run(s1, TM, [{ type: 'bet.put', value: { ...closed, hypothesis: 'rewrite history' }, reason: 'x', sourceIds: [] }]), 'invalid');
    expectOrg(() => run(s1, TM, [{ type: 'run.freeze', betId: 'B-QUEST', expectedPlanVersion: 1, mode: 'internal', participant: 'p', context: 'c' }]), 'invalid');
    const s2 = run(s1, TM, [{ type: 'bet.put', value: { ...closed, phase: 'explore', hypothesis: 'sharper' }, reason: 'reopen with redesign', sourceIds: [] }]).state;
    expect(s2.bets.find(b => b.id === 'B-QUEST')!.planVersion).toBe(2);
  });

  it('a supported or rejected verdict must cite actual evidence', () => {
    const quest = SEED.bets.find(b => b.id === 'B-QUEST')!;
    expectOrg(() => run(SEED, TM, [{ type: 'bet.put', value: { ...quest, phase: 'closed', review: { verdict: 'supported', summary: 's', limitations: 'l', evidenceIds: [], nextBetContext: 'n' } }, reason: 'x', sourceIds: [] }]), 'invalid');
  });

  it("a supported or rejected verdict must cite evidence from this bet, not another bet's", () => {
    const freeze = (s: State, betId: string) => {
      const r = run(s, TM, [{ type: 'run.freeze', betId, expectedPlanVersion: 1, mode: 'internal', participant: 'p', context: 'c' }]).state;
      return { s: r, runId: r.entries.at(-1)!.id };
    };
    const { s: s1, runId: questRun } = freeze(SEED, 'B-QUEST');
    const obs = run(s1, TM, [{ type: 'entry.add', scope: { betId: 'B-QUEST' }, data: { kind: 'observation', runId: questRun, value: { kind: 'other', text: 'quest saw it' }, provenance: 'observed', sourceExcerpt: '', refs: [] } }]).state;
    const questObs = obs.entries.at(-1)!.id;
    const review = (s: State, verdict: 'supported' | 'rejected', evidenceIds: string[]) =>
      run(s, TM, [{ type: 'bet.put', value: { ...s.bets.find(b => b.id === 'B-SAT')!, review: { verdict, summary: 's', limitations: 'l', evidenceIds, nextBetContext: 'n' } }, reason: 'verdict', sourceIds: [] }]);
    // Reject: only B-QUEST's run and observation (same root, strong evidence, wrong bet).
    for (const verdict of ['supported', 'rejected'] as const) {
      try {
        review(obs, verdict, [questRun, questObs]);
        throw new Error('accepted');
      } catch (e) {
        expect((e as OrgError).code).toBe('invalid');
        expect((e as OrgError).details.join('\n')).toMatch(/B-SAT: a .* verdict must cite evidence from this bet/);
      }
    }
    // Accept: B-SAT's own run or an observation of it (alongside the other bet's).
    const { s: s2, runId: satRun } = freeze(obs, 'B-SAT');
    expect(review(s2, 'supported', [questRun, satRun]).state.bets.find(b => b.id === 'B-SAT')!.review!.verdict).toBe('supported');
    const s3 = run(s2, TM, [{ type: 'entry.add', scope: { betId: 'B-SAT' }, data: { kind: 'observation', runId: satRun, value: { kind: 'other', text: 'sat saw it' }, provenance: 'observed', sourceExcerpt: '', refs: [] } }]).state;
    expect(review(s3, 'rejected', [s3.entries.at(-1)!.id]).state.bets.find(b => b.id === 'B-SAT')!.review!.verdict).toBe('rejected');
    // Reject: a review report scoped to B-SAT is the verdict itself, not evidence for it.
    const s4 = run(s3, REV, [submit({ kind: 'review', recommendation: { verdict: 'supported', summary: 's', limitations: 'l', evidenceIds: [satRun], nextBetContext: 'n' }, basedOnRunIds: [satRun] }, { betId: 'B-SAT' })]).state;
    expect(expectOrg(() => review(s4, 'supported', [questObs, s4.entries.at(-1)!.id]), 'invalid').details.join('\n')).toMatch(/must cite evidence from this bet/);
  });

  it("an output bet's own artifact and artifact_review count as its verdict evidence", () => {
    const s1 = run(SEED, TM, [
      { type: 'entry.add', as: '$art', scope: { betId: 'B-QUEST' }, data: { kind: 'artifact', label: 'questions v1', approach: 'consequential', refs: [{ label: 'q', uri: 'fixtures/q.md', version: 'v1' }] } },
      { type: 'entry.add', scope: { betId: 'B-QUEST' }, data: { kind: 'artifact_review', artifactId: '$art', observations: 'works on the fixtures', decision: 'accept', nextChange: 'none' } },
    ]).state;
    const [art, rev] = s1.entries.slice(-2).map(e => e.id);
    const quest = s1.bets.find(b => b.id === 'B-QUEST')!;
    const put = (evidenceIds: string[]) => run(s1, TM, [{ type: 'bet.put', value: { ...quest, review: { verdict: 'supported', summary: 's', limitations: 'l', evidenceIds, nextBetContext: 'n' } }, reason: 'verdict', sourceIds: [] }]);
    expect(put([art!, rev!]).state.bets.find(b => b.id === 'B-QUEST')!.review!.verdict).toBe('supported');
    // Another bet's artifact does not count.
    const sat = s1.bets.find(b => b.id === 'B-SAT')!;
    expect(expectOrg(() => run(s1, TM, [{ type: 'bet.put', value: { ...sat, review: { verdict: 'supported', summary: 's', limitations: 'l', evidenceIds: [art!], nextBetContext: 'n' } }, reason: 'verdict', sourceIds: [] }]), 'invalid').details.join('\n')).toMatch(/must cite evidence from this bet/);
  });

  it('planVersion bumps once per batch only for material design change', () => {
    const sat = SEED.bets.find(b => b.id === 'B-SAT')!;
    const flow = SEED.deliverables.find(d => d.id === 'D-FLOW')!;
    const titled = run(SEED, TM, SEED.deliverables.filter(d => d.betId === 'B-SAT').map(d => ({ type: 'deliverable.put' as const, value: { ...d, title: `${d.id} one-liner` }, reason: 'one-liners', sourceIds: [] }))).state;
    const s1 = run(titled, TM, [{ type: 'bet.put', value: { ...sat, nextAction: 'recruit', phase: 'execute', resultsSheetUrl: 'https://claude.ai/artifact/fixture-sheet' }, reason: 'bookkeeping', sourceIds: [] }]).state;
    expect(s1.bets.find(b => b.id === 'B-SAT')!.planVersion).toBe(1);
    const s2 = run(s1, TM, [
      { type: 'bet.put', value: { ...s1.bets.find(b => b.id === 'B-SAT')!, hypothesis: 'sharper' }, reason: 'design', sourceIds: [] },
      { type: 'deliverable.put', value: { ...s1.deliverables.find(d => d.id === 'D-FLOW')!, spec: { ...flow.spec, steps: ['Rant', 'Draft'] } as Deliverable['spec'] }, reason: 'design', sourceIds: [] },
    ]).state;
    expect(s2.bets.find(b => b.id === 'B-SAT')!.planVersion).toBe(2);
    const s3 = run(s2, TM, [{ type: 'deliverable.put', value: { ...s2.deliverables.find(d => d.id === 'D-FLOW')!, tickets: [{ id: 'DRE-1', url: 'https://linear.app/x/DRE-1', title: 't', nodeIds: ['F1'] }] }, reason: 'ticket linked', sourceIds: [] }]).state;
    expect(s3.bets.find(b => b.id === 'B-SAT')!.planVersion).toBe(2);
  });

  it('Linear contract: a deliverable leaves exploring only with its Linear project and tickets; an outcome bet needs its results sheet', () => {
    const flow = SEED.deliverables.find(d => d.id === 'D-FLOW')!;
    const sat = SEED.bets.find(b => b.id === 'B-SAT')!;
    const ticket = { id: 'DRE-1', url: 'https://linear.app/x/DRE-1', title: 't', nodeIds: ['F1'] };
    const project = { id: 'P-DRE-1', url: 'https://linear.app/x/project/p', name: 'Flow' };
    expect(expectOrg(() => run(SEED, TM, [{ type: 'deliverable.put', value: { ...flow, status: 'implementing', tickets: [ticket] }, reason: 'x', sourceIds: [] }]), 'invalid').message).toMatch(/Linear project/);
    expect(expectOrg(() => run(SEED, TM, [{ type: 'deliverable.put', value: { ...flow, status: 'implementing', linearProject: project }, reason: 'x', sourceIds: [] }]), 'invalid').message).toMatch(/tickets/);
    expect(expectOrg(() => run(SEED, TM, [{ type: 'deliverable.put', value: { ...flow, title: ' ', status: 'implementing', linearProject: project, tickets: [ticket] }, reason: 'x', sourceIds: [] }]), 'invalid').message).toMatch(/one-liner/);
    const ok = run(SEED, TM, [{ type: 'deliverable.put', value: { ...flow, title: 'The flow a peer walks', status: 'implementing', linearProject: project, tickets: [ticket] }, reason: 'project specified, tickets made', sourceIds: [] }]).state;
    expect(ok.deliverables.find(d => d.id === 'D-FLOW')).toMatchObject({ status: 'implementing', linearProject: project, title: 'The flow a peer walks' });
    expect(expectOrg(() => run(SEED, TM, [{ type: 'bet.put', value: { ...sat, phase: 'execute' }, reason: 'x', sourceIds: [] }]), 'invalid').message).toMatch(/results sheet/);
    const initiative = { id: 'I-1', url: 'https://linear.app/x/initiative/cap', name: 'B-SAT' };
    const explore = { id: 'P-DRE-2', url: 'https://linear.app/x/project/explore', name: 'B-SAT · explore' };
    const linked = run(SEED, TM, [{ type: 'bet.put', value: { ...sat, linearInitiative: initiative, exploreProject: explore, exploreTickets: [ticket], resultsSheetUrl: 'https://claude.ai/artifact/x' }, reason: 'linked', sourceIds: [] }]).state;
    expect(linked.bets.find(b => b.id === 'B-SAT')).toMatchObject({ linearInitiative: initiative, exploreProject: explore, exploreTickets: [ticket], resultsSheetUrl: 'https://claude.ai/artifact/x', planVersion: 1 }); // a link is not a design change
    // Old data: 'specified' reads as implementing, and the new fields default.
    const old = State.parse({ ...JSON.parse(JSON.stringify(SEED)), deliverables: SEED.deliverables.map(d => { const { title, linearProject, ...rest } = d; return d.id === 'D-FLOW' ? { ...rest, status: 'specified' } : rest; }) });
    expect(old.deliverables.find(d => d.id === 'D-FLOW')).toMatchObject({ status: 'implementing', title: '', linearProject: null });
  });

  it('a bet leaves explore only when every deliverable has its one-liner title', () => {
    const sat = SEED.bets.find(b => b.id === 'B-SAT')!;
    const rows = SEED.deliverables.filter(d => d.betId === 'B-SAT');
    const sheet = { ...sat, phase: 'execute' as const, resultsSheetUrl: 'https://claude.ai/artifact/x' };
    const blank = run(SEED, TM, rows.map((d, i) => ({ type: 'deliverable.put' as const, value: { ...d, title: i === 0 ? '' : d.title || `row ${i}` }, reason: 'x', sourceIds: [] })));
    expect(expectOrg(() => run(blank.state, TM, [{ type: 'bet.put', value: sheet, reason: 'x', sourceIds: [] }]), 'invalid').message).toMatch(/one-liner title.*missing: /);
    const titled = run(SEED, TM, rows.map((d, i) => ({ type: 'deliverable.put' as const, value: { ...d, title: d.title || `row ${i}` }, reason: 'x', sourceIds: [] }))).state;
    expect(run(titled, TM, [{ type: 'bet.put', value: sheet, reason: 'go', sourceIds: [] }]).state.bets.find(b => b.id === 'B-SAT')!.phase).toBe('execute');
  });

  it('a client-supplied planVersion is ignored', () => {
    const sat = SEED.bets.find(b => b.id === 'B-SAT')!;
    const s = run(SEED, TM, [{ type: 'bet.put', value: { ...sat, planVersion: 9, nextAction: 'x' }, reason: 'x', sourceIds: [] }]).state;
    expect(s.bets.find(b => b.id === 'B-SAT')!.planVersion).toBe(1);
  });

  it('close / reopen / review are independent per bet and closing needs a review', () => {
    const quest = SEED.bets.find(b => b.id === 'B-QUEST')!;
    expectOrg(() => run(SEED, TM, [{ type: 'bet.put', value: { ...quest, phase: 'closed' }, reason: 'x', sourceIds: [] }]), 'invalid');
    const review = { verdict: 'inconclusive' as const, summary: 's', limitations: 'l', evidenceIds: [], nextBetContext: 'next' };
    const s1 = run(SEED, TM, [{ type: 'bet.put', value: { ...quest, phase: 'closed', review }, reason: 'verdict', sourceIds: [] }]).state;
    expect(s1.bets.find(b => b.id === 'B-SAT')!.phase).toBe('explore');
    expect(s1.bets.find(b => b.id === 'B-STORY')!.phase).toBe('explore');
    const s2 = run(s1, TM, [{ type: 'bet.put', value: { ...s1.bets.find(b => b.id === 'B-QUEST')!, phase: 'explore' }, reason: 'reopen for more evidence', sourceIds: [] }]).state;
    expect(s2.bets.find(b => b.id === 'B-QUEST')!.review).toEqual(review);
    const history = s2.entries.filter(e => e.data.kind === 'change' && e.data.entityId === 'B-QUEST');
    expect(history).toHaveLength(2);
  });

  it('adopts an artifact by explicit entry id; ready requires real evidence; ticket status alone is not readiness', () => {
    const s1 = run(SEED, TM, [{ type: 'entry.add', scope: { betId: 'B-QUEST' }, data: { kind: 'artifact', label: 'question proto v1', approach: 'two variants', refs: [{ label: 'proto', uri: 'file:///tmp/p.md' }] } }]).state;
    const artifactId = s1.entries.at(-1)!.id;
    const comm = s1.deliverables.find(d => d.id === 'D-FLOW')!;
    const s2 = run(s1, TM, [{ type: 'deliverable.put', value: { ...comm, selectedArtifactIds: [artifactId] }, reason: 'adopt question proto', sourceIds: [artifactId] }]).state;
    expect(s2.deliverables.find(d => d.id === 'D-FLOW')!.selectedArtifactIds).toEqual([artifactId]);
    expect(s2.deliverables.find(d => d.id === 'D-QUEST')!.status).toBe('exploring'); // not implicitly ready
    expectOrg(() => run(s2, TM, [{ type: 'deliverable.put', value: { ...comm, selectedArtifactIds: ['E-NOPE'] }, reason: 'x', sourceIds: [] }]), 'invalid');
    expectOrg(() => run(s2, TM, [{ type: 'deliverable.put', value: { ...comm, status: 'ready' }, reason: 'x', sourceIds: [] }]), 'invalid');
    const s3 = run(s2, EXEC, [submit({ kind: 'ticket_state', before: null, after: { id: 'DRE-9', stateId: 'done', name: 'Done', type: 'completed', updatedAt: 't1' } }, { betId: 'B-SAT', deliverableId: 'D-FLOW' })]).state;
    const tsId = s3.entries.at(-1)!.id;
    expectOrg(() => run(s3, TM, [{ type: 'deliverable.put', value: { ...s3.deliverables.find(d => d.id === 'D-FLOW')!, status: 'ready', readyEvidenceIds: [tsId] }, reason: 'done ticket', sourceIds: [] }]), 'invalid');
  });

  it('a ticket can be linked to only one deliverable', () => {
    const t = { id: 'DRE-2', url: 'u', title: 't', nodeIds: [] };
    const s1 = run(SEED, TM, [{ type: 'deliverable.put', value: { ...SEED.deliverables.find(d => d.id === 'D-FLOW')!, tickets: [t] }, reason: 'x', sourceIds: [] }]).state;
    expectOrg(() => run(s1, TM, [{ type: 'deliverable.put', value: { ...s1.deliverables.find(d => d.id === 'D-PERSON')!, tickets: [t] }, reason: 'x', sourceIds: [] }]), 'invalid');
  });
});

describe('runs and observations', () => {
  const frozen = () => {
    const s1 = run(SEED, TM, [{ type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'external', participant: 'P-01', context: 'peer, assisted once' }]).state;
    return { s1, runId: s1.entries.at(-1)!.id };
  };

  it('a frozen run stays byte-for-byte unchanged after later design edits', () => {
    const { s1, runId } = frozen();
    const before = JSON.stringify(s1.entries.find(e => e.id === runId));
    const sat = s1.bets.find(b => b.id === 'B-SAT')!;
    const s2 = run(s1, TM, [{ type: 'bet.put', value: { ...sat, hypothesis: 'changed', protocol: { ...sat.protocol, questions: [] } }, reason: 'redesign', sourceIds: [] }]).state;
    expect(s2.bets.find(b => b.id === 'B-SAT')!.planVersion).toBe(2);
    expect(JSON.stringify(s2.entries.find(e => e.id === runId))).toBe(before);
  });

  it('refuses to freeze against a stale planVersion (no reconstruction from a newer plan)', () => {
    const sat = SEED.bets.find(b => b.id === 'B-SAT')!;
    const s1 = run(SEED, TM, [{ type: 'bet.put', value: { ...sat, hypothesis: 'v2' }, reason: 'x', sourceIds: [] }]).state;
    expectOrg(() => run(s1, TM, [{ type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'external', participant: 'P', context: 'late' }]), 'stale');
  });

  it('§4.1 a late run frozen with retrospective: true is labelled, keeps its occurredAt, and still needs the tested plan to be current', () => {
    const late = { type: 'run.freeze' as const, betId: 'B-SAT', expectedPlanVersion: 1, mode: 'external' as const, participant: 'P-late', context: 'held last week; plan and artifacts unchanged since' };
    const s1 = run(SEED, TM, [{ ...late, occurredAt: '2026-11-28T15:00:00.000Z', retrospective: true }]).state;
    const r = s1.entries.at(-1)!;
    expect(r.data).toMatchObject({ kind: 'run', retrospective: true, occurredAt: '2026-11-28T15:00:00.000Z' });
    expect(r.at).toBe('2026-12-06T10:00:00.000Z'); // recorded now, occurred earlier
    expect(r.data.kind === 'run' && r.data.snapshot).toEqual(snapshotRun(SEED, 'B-SAT')); // the current plan, not a reconstruction
    // A live run carries no label (retrospective: false is not stored either) and occurredAt defaults to the apply time.
    for (const cmd of [late, { ...late, retrospective: false }]) {
      const live = run(SEED, TM, [cmd]).state.entries.at(-1)!;
      expect(live.data.kind).toBe('run');
      expect('retrospective' in live.data).toBe(false);
      expect(live.data.kind === 'run' && live.data.occurredAt).toBe('2026-12-06T10:00:00.000Z');
    }
    // Once the plan has moved on, the label does not let a late run be frozen against the old version.
    const sat = SEED.bets.find(b => b.id === 'B-SAT')!;
    const s2 = run(SEED, TM, [{ type: 'bet.put', value: { ...sat, hypothesis: 'v2' }, reason: 'x', sourceIds: [] }]).state;
    expectOrg(() => run(s2, TM, [{ ...late, retrospective: true }]), 'stale');
  });

  it('freezes actual artifact ids, and validates overrides', () => {
    const s0 = run(SEED, TM, [{ type: 'entry.add', scope: { betId: 'B-SAT' }, data: { kind: 'artifact', label: 'flow v2', approach: 'a', refs: [] } }]).state;
    const art = s0.entries.at(-1)!.id;
    const s1 = run(s0, TM, [{ type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'internal', participant: 'self', context: 'c', artifactOverrides: [{ deliverableId: 'D-FLOW', artifactIds: [art] }] }]).state;
    const r = s1.entries.at(-1)!;
    expect(r.data.kind === 'run' && r.data.snapshot.deliverables.find(d => d.id === 'D-FLOW')!.artifactIds).toEqual([art]);
    expectOrg(() => run(s0, TM, [{ type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'internal', participant: 'self', context: 'c', artifactOverrides: [{ deliverableId: 'D-FLOW', artifactIds: ['E-NOPE'] }] }]), 'invalid');
    expect(snapshotRun(SEED, 'B-SAT').deliverables).toHaveLength(4);
  });

  it('observations must use the run\'s frozen question/metric ids; unknown is null; corrections supersede without deleting', () => {
    const { s1, runId } = frozen();
    const add = (s: State, data: object) => run(s, TM, [{ type: 'entry.add', scope: { betId: 'B-SAT' }, data: { kind: 'observation', runId, provenance: 'measured', sourceExcerpt: '', refs: [], ...data } as never }]).state;
    const s2 = add(s1, { value: { kind: 'metric', metricId: 'M1', value: null, baselineValue: null, note: 'not timed' } });
    const obsId = s2.entries.at(-1)!.id;
    expectOrg(() => add(s2, { value: { kind: 'question', questionId: 'Q-INVENTED', answer: 'x' } }), 'invalid');
    const s3 = add(s2, { value: { kind: 'metric', metricId: 'M1', value: 12, baselineValue: null, note: 'found the timer' }, supersedesId: obsId });
    expect(s3.entries.find(e => e.id === obsId)).toBeTruthy();
    expect(s3.entries.filter(e => e.data.kind === 'observation')).toHaveLength(2);
  });
});

describe('reports, roles, staleness and idempotency', () => {
  it('an execution report cannot mutate canonical entities', () => {
    const n = SEED.nodes[0];
    expectOrg(() => reduce(SEED, req(EXEC, [{ type: 'node.put', value: { ...n, title: 'hijack' }, reason: 'x', sourceIds: [] }], 0), metaGen()), 'forbidden');
    expectOrg(() => reduce(SEED, req(EXEC, [{ type: 'ack', reportId: 'E-1', disposition: 'applied', summary: 's' }], 0), metaGen()), 'forbidden');
  });

  it('role-aware scope: bound sessions cannot report into another bet; bet manager may propose its own new bet id', () => {
    expectOrg(() => run(SEED, EXEC, [submit(ctx('x'), { betId: 'B-QUEST' })]), 'forbidden');
    expectOrg(() => run(SEED, EXEC, [submit(ctx('x'), { betId: 'B-SAT', deliverableId: 'D-CTA' })]), 'forbidden');
    const bm: Binding = { sessionId: 'bm-2', role: 'bet-manager', betId: 'B-FRESH' };
    const quest = SEED.bets.find(b => b.id === 'B-QUEST')!;
    const proposal: Report = { kind: 'bet_proposal', bet: { ...quest, id: 'B-FRESH' }, deliverables: [{ ...SEED.deliverables.find(d => d.id === 'D-QUEST')!, id: 'D-FRESH', betId: 'B-FRESH' }], reason: 'new output bet' };
    const s = run(SEED, bm, [submit(proposal, { betId: 'B-FRESH', deliverableId: 'D-FRESH' })]).state;
    expect(s.bets.some(b => b.id === 'B-FRESH')).toBe(false); // still only a report
    expectOrg(() => run(SEED, EXEC, [submit(proposal, { betId: 'B-SAT' })]), 'forbidden');
  });

  it('one manager consumes several reports and commits changes + acks together', () => {
    let s = run(SEED, EXEC, [submit(ctx('discovery A'), { betId: 'B-SAT', deliverableId: 'D-FLOW' })]).state;
    s = run(s, REV, [submit(ctx('peer note'), { betId: 'B-SAT' })]).state;
    const [a, b] = s.entries.slice(-2).map(e => e.id);
    const f1 = s.nodes.find(n => n.id === 'F1')!;
    const out = run(s, TM, [
      { type: 'node.put', value: { ...f1, context: f1.context + ' Discovery A.' }, reason: 'reconcile', sourceIds: [a] },
      { type: 'ack', reportId: a, disposition: 'applied', summary: 'F1 context' },
      { type: 'ack', reportId: b, disposition: 'needs_followup', summary: 'which participant?' },
    ]);
    expect(out.result.revision).toBe(s.revision + 1);
    expect(out.state.entries.filter(e => e.data.kind === 'ack')).toHaveLength(2);
    expectOrg(() => run(out.state, TM, [{ type: 'ack', reportId: a, disposition: 'applied', summary: 'again' }]), 'invalid');
  });

  it('a report arriving mid-reconciliation makes the manager write stale; the new report is retained', () => {
    const s1 = run(SEED, EXEC, [submit(ctx('first'), { betId: 'B-SAT', deliverableId: 'D-FLOW' })]).state;
    const managerBase = s1.revision;
    const s2 = run(s1, REV, [submit(ctx('arrived meanwhile'), { betId: 'B-SAT' })]).state;
    const first = s1.entries.at(-1)!.id;
    expectOrg(() => reduce(s2, req(TM, [{ type: 'ack', reportId: first, disposition: 'recorded', summary: 's' }], managerBase), metaGen(5000)), 'stale');
    expect(s2.entries.at(-1)!.data.kind).toBe('report');
  });

  it('canonical commands require expectedRevision', () => {
    expectOrg(() => reduce(SEED, { actor: TM, requestId: 'x', commands: [{ type: 'ack', reportId: 'E', disposition: 'applied', summary: 's' }] }, metaGen()), 'invalid');
  });

  it('duplicate request ids replay; a different payload under the same id conflicts', () => {
    const doc = { ...emptyDoc(), state: SEED };
    const r: ApplyRequest = { actor: EXEC, requestId: 'same', commands: [submit(ctx('once'), { betId: 'B-SAT', deliverableId: 'D-FLOW' })] };
    const a = applyRequest(doc, r, metaGen());
    const b = applyRequest(a.doc, r, metaGen(50));
    expect(b.replayed).toBe(true);
    expect(b.result).toEqual(a.result);
    expect(b.doc.state.entries).toHaveLength(1);
    expectOrg(() => applyRequest(a.doc, { ...r, commands: [submit(ctx('different'), { betId: 'B-SAT' })] }, metaGen(60)), 'conflict');
  });

  it('ticket transition dedupe: same key or same observed state without timestamp is not duplicated; later transitions are kept', () => {
    const ts = (stateId: string, updatedAt: string | null) => ({ kind: 'ticket_state' as const, before: null, after: { id: 'DRE-6', stateId, name: stateId, type: 'started' as const, updatedAt } });
    const scope = { betId: 'B-SAT', deliverableId: 'D-FLOW' };
    let s = run(SEED, EXEC, [submit(ts('s1', 't1'), scope, 'DRE-6:none:s1:t1')]).state;
    const again = run(s, EXEC, [submit(ts('s1', 't1'), scope, 'DRE-6:none:s1:t1')]);
    expect(again.state).toBe(s);
    expect(again.result.entryIds).toEqual([s.entries.at(-1)!.id]);
    s = run(s, EXEC, [submit(ts('s1', null), scope)]).state; // no timestamp, same observed state -> dropped
    expect(s.entries.filter(e => e.data.kind === 'report')).toHaveLength(1);
    s = run(s, EXEC, [submit(ts('s2', null), scope)]).state; // legit later transition
    s = run(s, EXEC, [submit(ts('s1', null), scope)]).state; // reopened back -> kept
    expect(s.entries.filter(e => e.data.kind === 'report')).toHaveLength(3);
  });

  it('a rejected command leaves state unchanged (whole batch)', () => {
    const snapshot = JSON.stringify(SEED);
    expectOrg(() => run(SEED, TM, [
      { type: 'node.put', value: node('OK', 'G1'), reason: 'fine', sourceIds: [] },
      { type: 'node.put', value: node('BAD', 'MISSING'), reason: 'bad', sourceIds: [] },
    ]), 'invalid');
    expect(JSON.stringify(SEED)).toBe(snapshot);
  });

  it('a dedupeKey reused for a different report is a conflict, not a silent drop', () => {
    const s1 = run(SEED, EXEC, [submit(ctx('first'), { betId: 'B-SAT', deliverableId: 'D-FLOW' }, 'k1')]).state;
    expectOrg(() => run(s1, EXEC, [submit(ctx('different'), { betId: 'B-SAT', deliverableId: 'D-FLOW' }, 'k1')]), 'conflict');
  });

  it('results reports cannot invent question or metric ids', () => {
    const s1 = run(SEED, TM, [{ type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'external', participant: 'P', context: 'c' }]).state;
    const runId = s1.entries.at(-1)!.id;
    expectOrg(() => run(s1, REV, [submit({ kind: 'results', runId, rawNotes: 'n', observations: [{ value: { kind: 'question', questionId: 'Q-FAKE', answer: 'a' }, provenance: 'participant_said', sourceExcerpt: '', refs: [] }] }, { betId: 'B-SAT' })]), 'invalid');
  });

  it('a bound session must scope its report to its bet; a bet manager may propose a new bet id', () => {
    expectOrg(() => run(SEED, EXEC, [submit(ctx('unscoped'), {})]), 'invalid');
    const quest = SEED.bets.find(b => b.id === 'B-QUEST')!;
    const proposal: Report = { kind: 'bet_proposal', bet: { ...quest, id: 'B-FRESH' }, deliverables: [{ ...SEED.deliverables.find(d => d.id === 'D-QUEST')!, id: 'D-FRESH', betId: 'B-FRESH' }], reason: 'next bet' };
    const s = run(SEED, BM, [submit(proposal, { betId: 'B-FRESH' })]).state;
    expect(s.entries.at(-1)!.data.kind).toBe('report');
  });

  it('results need a frozen run; reviews need persisted evidence', () => {
    expectOrg(() => run(SEED, REV, [submit({ kind: 'results', runId: 'E-NONE', rawNotes: 'n', observations: [] }, { betId: 'B-SAT' })]), 'not_found');
    expectOrg(() => run(SEED, REV, [submit({ kind: 'review', recommendation: { verdict: 'supported', summary: 's', limitations: 'l', evidenceIds: ['E-NONE'], nextBetContext: 'n' }, basedOnRunIds: [] }, { betId: 'B-SAT' })]), 'not_found');
  });

  it('change sources must exist; reason is required', () => {
    const n = SEED.nodes[1];
    expectOrg(() => run(SEED, TM, [{ type: 'node.put', value: { ...n, context: 'x' }, reason: 'r', sourceIds: ['E-FAKE'] }]), 'not_found');
    expectOrg(() => run(SEED, TM, [{ type: 'node.put', value: { ...n, context: 'x' }, reason: '', sourceIds: [] }]), 'invalid');
  });

  it('an identical put is a no-op: no change entry, no revision bump', () => {
    const out = run(SEED, TM, [{ type: 'node.put', value: SEED.nodes[0], reason: 'same', sourceIds: [] }]);
    expect(out.state).toBe(SEED);
    expect(out.result.revision).toBe(SEED.revision);
  });

  it('digest ignores key order', () => {
    expect(digest({ a: 1, b: [1, { c: 2, d: 3 }] })).toBe(digest({ b: [1, { d: 3, c: 2 }], a: 1 }));
    expect(digest({ a: 1 })).not.toBe(digest({ a: 2 }));
  });
});

describe('digest format', () => {
  it('is always 16 lowercase hex characters', () => {
    for (let i = 0; i < 500; i++) expect(digest({ i, s: 'x'.repeat(i % 37) })).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('batch labels and dedupe reporting', () => {
  it('one manager batch materializes a prototype_review as artifact + review and cites it via $labels', () => {
    const s1 = run(SEED, BM, [submit({ kind: 'prototype_review', label: 'brief v1', approach: 'a', refs: [{ label: 'p', uri: 'fixtures/p.md' }], observations: 'o', decision: 'accept', nextChange: 'none' }, { betId: 'B-SAT' })]).state;
    const pr = s1.entries.at(-1)!.id;
    const flow = s1.deliverables.find(d => d.id === 'D-FLOW')!;
    const f1 = s1.nodes.find(n => n.id === 'F1')!;
    const out = run(s1, TM, [
      { type: 'entry.add', scope: { betId: 'B-SAT' }, data: { kind: 'artifact', label: 'brief v1', approach: 'a', refs: [{ label: 'p', uri: 'fixtures/p.md' }] }, as: '$art' },
      { type: 'entry.add', scope: { betId: 'B-SAT' }, data: { kind: 'artifact_review', artifactId: '$art', observations: 'o', decision: 'accept', nextChange: 'none' } },
      { type: 'deliverable.put', value: { ...flow, selectedArtifactIds: ['$art'] }, reason: 'adopt', sourceIds: [pr, '$art'] },
      { type: 'node.put', value: { ...f1, stage: 'prototyped', evidenceIds: ['$art'] }, reason: 'prototype exists', sourceIds: [pr] },
      { type: 'ack', reportId: pr, disposition: 'applied', summary: 'materialized' },
    ]);
    const art = out.result.labels!.$art;
    expect(out.state.entries.find(e => e.id === art)!.data.kind).toBe('artifact');
    expect(out.state.deliverables.find(d => d.id === 'D-FLOW')!.selectedArtifactIds).toEqual([art]);
    expect(out.state.nodes.find(n => n.id === 'F1')!.evidenceIds).toEqual([art]);
    const review = out.state.entries.find(e => e.data.kind === 'artifact_review')!;
    expect(review.data.kind === 'artifact_review' && review.data.artifactId).toBe(art);
  });

  it('a duplicate label or an unresolved label is rejected', () => {
    const add = (as: string) => ({ type: 'entry.add' as const, scope: { betId: 'B-SAT' }, data: { kind: 'artifact' as const, label: 'x', approach: 'a', refs: [] }, as });
    expectOrg(() => run(SEED, TM, [add('$a'), add('$a')]), 'invalid');
    expectOrg(() => run(SEED, TM, [{ type: 'entry.add', scope: { betId: 'B-SAT' }, data: { kind: 'artifact_review', artifactId: '$never', observations: 'o', decision: 'accept', nextChange: 'n' } }]), 'not_found');
  });

  it('reports which submit ids were deduplicated', () => {
    const ts: Report = { kind: 'ticket_state', before: null, after: { id: 'DRE-6', stateId: 's1', name: 'Todo', type: 'unstarted', updatedAt: 't1' } };
    const s1 = run(SEED, EXEC, [submit(ts, { betId: 'B-SAT', deliverableId: 'D-FLOW' }, 'DRE-6:none:s1:t1')]);
    const again = run(s1.state, EXEC, [submit(ts, { betId: 'B-SAT', deliverableId: 'D-FLOW' }, 'DRE-6:none:s1:t1')]);
    expect(again.result.deduped).toEqual(s1.result.entryIds);
    expect(s1.result.deduped).toBeUndefined();
  });

  it('a replayed apply returns the same ApplyResult as the first time, deduped and labels included', () => {
    const ts: Report = { kind: 'ticket_state', before: null, after: { id: 'DRE-7', stateId: 's1', name: 'Todo', type: 'unstarted', updatedAt: 't1' } };
    const scope = { betId: 'B-SAT', deliverableId: 'D-FLOW' };
    const d0 = applyRequest({ ...emptyDoc(), state: SEED }, { actor: EXEC, requestId: 'first', commands: [submit(ts, scope, 'DRE-7:none:s1:t1')] }, metaGen(100));
    const dupReq: ApplyRequest = { actor: EXEC, requestId: 'dup', commands: [submit(ts, scope, 'DRE-7:none:s1:t1')] };
    const d1 = applyRequest(d0.doc, dupReq, metaGen(200));
    expect(d1.result.deduped).toEqual(d0.result.entryIds);
    const d1r = applyRequest(d1.doc, dupReq, metaGen(300));
    expect(d1r.replayed).toBe(true);
    expect(d1r.result).toEqual(d1.result);

    const labelled: ApplyRequest = { actor: TM, requestId: 'lab', expectedRevision: d1.doc.state.revision, commands: [
      { type: 'entry.add', scope: { betId: 'B-SAT' }, data: { kind: 'artifact', label: 'x', approach: 'a', refs: [] }, as: '$art' },
    ] };
    const l1 = applyRequest(d1.doc, labelled, metaGen(400));
    expect(l1.result.labels?.$art).toBeDefined();
    const l1r = applyRequest(l1.doc, labelled, metaGen(500));
    expect(l1r.replayed).toBe(true);
    expect(l1r.result).toEqual(l1.result);
    // A plain apply stores neither field, so its replay stays { revision, entryIds }.
    expect(Object.keys(d0.doc.receipts.first).sort()).toEqual(['digest', 'entryIds', 'revision']);
    expect(Object.keys(applyRequest(d0.doc, { actor: EXEC, requestId: 'first', commands: [submit(ts, scope, 'DRE-7:none:s1:t1')] }, metaGen(600)).result).sort()).toEqual(['entryIds', 'revision']);
  });

  it('receipts written before deduped/labels existed still parse and replay', () => {
    const old = WorkspaceDoc.parse({ state: emptyState(), receipts: { r: { digest: 'd', revision: 1, entryIds: ['E-1'] } } });
    expect(old.receipts.r).toEqual({ digest: 'd', revision: 1, entryIds: ['E-1'] });
    expect(WorkspaceDoc.safeParse({ state: emptyState(), receipts: { r: { digest: 'd', revision: 1, entryIds: [], deduped: ['E-1'], labels: { $a: 'E-2' } } } }).success).toBe(true);
  });
});
