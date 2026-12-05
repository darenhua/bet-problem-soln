// Adversarial checks of the pure reducer against SPEC.md §3, §3.1, §3.2, §4.1, §6, §10.1.
// Cases in the "CONFIRMED DEFECT" block fail against the current reducer on purpose: each one is a
// spec violation. Cases in the "REGRESSION" block pass and guard behaviour that is already right.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyRequest, reduce, validate } from './reduce';
import { OrgError, State, emptyDoc, type ApplyMeta, type ApplyRequest, type Binding, type Command, type Deliverable, type ProblemNode, type Report } from './types';

const SEED: State = State.parse(JSON.parse(readFileSync(new URL('../../examples/seed-state.json', import.meta.url), 'utf8')));
const TM: Binding = { sessionId: 'tm-1', role: 'tree-manager' };
const EXEC: Binding = { sessionId: 'ex-1', role: 'execution', betId: 'B-SAT', deliverableId: 'D-FLOW' };
const REV: Binding = { sessionId: 'rv-1', role: 'reviewer', betId: 'B-SAT' };

let idN = 0;
const meta = (): ApplyMeta => ({ at: '2026-12-06T10:00:00.000Z', newId: p => `${p}-adv-${++idN}` });
let reqN = 0;
const req = (actor: Binding, commands: Command[], expectedRevision?: number): ApplyRequest => ({ actor, commands, requestId: `adv-${++reqN}`, ...(expectedRevision !== undefined ? { expectedRevision } : {}) });
const run = (s: State, actor: Binding, commands: Command[]) => reduce(s, req(actor, commands, actor.role === 'tree-manager' ? s.revision : undefined), meta());
const expectOrg = (fn: () => unknown, code?: OrgError['code']) => {
  let thrown: unknown;
  try {
    fn();
  } catch (e) {
    thrown = e;
  }
  expect(thrown, 'expected the reducer to reject this request').toBeInstanceOf(OrgError);
  if (code) expect((thrown as OrgError).code).toBe(code);
  return thrown as OrgError;
};
const node = (id: string, parentId: string | null, extra: Partial<ProblemNode> = {}): ProblemNode => ({
  id, parentId, kind: parentId ? 'subproblem' : 'goal', title: id, problem: 'p', rationale: 'r', context: '', candidateSolution: '',
  dependsOnIds: [], criterion: 'c', verificationScope: 's', stage: 'open', evidenceIds: [], ...extra,
});
const submit = (payload: Report, scope = {}, dedupeKey?: string): Command => ({ type: 'submit', scope, payload, ...(dedupeKey ? { dedupeKey } : {}) });
const ctx = (text: string): Report => ({ kind: 'context', text, refs: [] });
const lastId = (s: State) => s.entries.at(-1)!.id;
const nodeOf = (s: State, id: string) => s.nodes.find(n => n.id === id)!;
const betOf = (s: State, id: string) => s.bets.find(b => b.id === id)!;
const delOf = (s: State, id: string) => s.deliverables.find(d => d.id === id)!;

describe('FIXED DEFECTS (adversarial review regressions)', () => {
  it('D1a entry.add validates its scope: a derived entry cannot be scoped to a bet that does not exist', () => {
    // §4.1 "All commands validate scope, references ..."
    expectOrg(() => run(SEED, TM, [{ type: 'entry.add', scope: { betId: 'B-GHOST' }, data: { kind: 'artifact', label: 'a', approach: 'a', refs: [] } }]));
  });

  it('D1b entry.add validates its scope: a derived entry cannot be scoped to a node that does not exist', () => {
    // §4.1 "All commands validate scope, references ..."
    expectOrg(() => run(SEED, TM, [{ type: 'entry.add', scope: { nodeId: 'N-GHOST' }, data: { kind: 'artifact', label: 'a', approach: 'a', refs: [] } }]));
  });

  it('D1c an observation entry cannot be scoped to a different bet than the run it belongs to', () => {
    // §4.1 "All commands validate scope"; §6.2 observations are "keyed to one immutable run"
    const s1 = run(SEED, TM, [{ type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'external', participant: 'P-01', context: 'c' }]).state;
    const runId = lastId(s1);
    expectOrg(() => run(s1, TM, [{ type: 'entry.add', scope: { betId: 'B-QUEST' }, data: { kind: 'observation', runId, value: { kind: 'other', text: 't' }, provenance: 'observed', sourceExcerpt: '', refs: [] } }]));
  });

  it('D2 a reviewer bound to B-SAT cannot scope a report to a deliverable of another bet', () => {
    // §3 "scope validation on report ingress is role-aware"; §4.1 "All commands validate scope"
    expectOrg(() => run(SEED, REV, [submit(ctx('note'), { betId: 'B-SAT', deliverableId: 'D-QUEST' })]));
  });

  it('D3 a reviewer bound to B-SAT cannot submit results for a run of another bet', () => {
    // §3 role-aware ingress scope; §6.2 "A single results report ... keyed to one immutable run"
    const s1 = run(SEED, TM, [{ type: 'run.freeze', betId: 'B-QUEST', expectedPlanVersion: 1, mode: 'internal', participant: 'self', context: 'c' }]).state;
    const questRun = lastId(s1);
    expectOrg(() => run(s1, REV, [submit({ kind: 'results', runId: questRun, rawNotes: 'n', observations: [] }, { betId: 'B-SAT' })]));
  });

  it('D5 node evidence must come from the same root (cross-root evidence rejected)', () => {
    // §10.1 "Scope and evidence must refer to same root"
    const s1 = run(SEED, TM, [
      { type: 'node.put', value: node('R2', null), reason: 'second root', sourceIds: [] },
      { type: 'entry.add', scope: { rootId: 'G1', betId: 'B-SAT' }, data: { kind: 'artifact', label: 'G1 artifact', approach: 'a', refs: [] } },
    ]).state;
    const g1Artifact = s1.entries.find(e => e.data.kind === 'artifact')!.id;
    expectOrg(() => run(s1, TM, [{ type: 'node.put', value: { ...nodeOf(s1, 'R2'), stage: 'prototyped', evidenceIds: [g1Artifact] }, reason: 'x', sourceIds: [] }]));
  });

  it('D6 a planVersion bump caused by a deliverable edit emits a change entry for the bet', () => {
    // §4.1 "The reducer emits change entries for every actual entity diff."
    const flow = delOf(SEED, 'D-FLOW');
    const s = run(SEED, TM, [{ type: 'deliverable.put', value: { ...flow, spec: { ...flow.spec, steps: ['Rant', 'Draft'] } as Deliverable['spec'] }, reason: 'design', sourceIds: [] }]).state;
    expect(betOf(s, 'B-SAT').planVersion).toBe(2); // the bet entity did change
    const betChanges = s.entries.filter(e => e.data.kind === 'change' && e.data.entityId === 'B-SAT');
    expect(betChanges).toHaveLength(1);
  });

  const revertInBatch = () => {
    const sat = betOf(SEED, 'B-SAT');
    return run(SEED, TM, [
      { type: 'bet.put', value: { ...sat, hypothesis: 'temporary' }, reason: 'try', sourceIds: [] },
      { type: 'bet.put', value: sat, reason: 'undo', sourceIds: [] },
    ]);
  };
  it('D7a a material edit reverted within the same batch does not bump planVersion', () => {
    // §4.1 "planVersion increments exactly when material experiment design changes"
    expect(betOf(revertInBatch().state, 'B-SAT').planVersion).toBe(1);
  });

  it('D7b a batch whose net entity diff is empty writes no change entry and no new revision', () => {
    // §4.1 "The reducer emits change entries for every actual entity diff." (node edit then undo, so no planVersion involved)
    const f1 = nodeOf(SEED, 'F1');
    const out = run(SEED, TM, [
      { type: 'node.put', value: { ...f1, title: 'temporary' }, reason: 'try', sourceIds: [] },
      { type: 'node.put', value: f1, reason: 'undo', sourceIds: [] },
    ]);
    expect(out.state.entries.filter(e => e.data.kind === 'change')).toHaveLength(0);
    expect(out.result.revision).toBe(SEED.revision);
  });

  it('D9 ticket status alone is not artifact evidence for "prototyped"', () => {
    // §3.1 "prototyped: relevant proposed solution exists with artifact evidence"; "Ticket completion is execution evidence only."
    const s1 = run(SEED, EXEC, [submit({ kind: 'ticket_state', before: null, after: { id: 'DRE-9', stateId: 'done', name: 'Done', type: 'completed', updatedAt: 't1' } }, { betId: 'B-SAT', deliverableId: 'D-FLOW' })]).state;
    const ts = lastId(s1);
    expectOrg(() => run(s1, TM, [{ type: 'node.put', value: { ...nodeOf(s1, 'C1'), stage: 'prototyped', evidenceIds: [ts] }, reason: 'ticket done', sourceIds: [ts] }]));
  });

  it('D10 an execution (work) report alone does not make a deliverable ready', () => {
    // §6.3 table: "Linear workflow state, execution report" -> does not establish "Readiness, validation or value on its own"
    const work: Report = { kind: 'work', ticketIds: ['DRE-9'], accomplished: 'ticket done', artifacts: [], checks: [], discoveries: [], blockers: [], suggestedNext: '' };
    const s1 = run(SEED, EXEC, [submit(work, { betId: 'B-SAT', deliverableId: 'D-FLOW' })]).state;
    const w = lastId(s1);
    expectOrg(() => run(s1, TM, [{ type: 'deliverable.put', value: { ...delOf(s1, 'D-FLOW'), status: 'ready', readyEvidenceIds: [w] }, reason: 'work done', sourceIds: [w] }]));
  });

  it('D11 Infinity (JSON.parse("1e999")) and null must not share a digest: a different payload under the same requestId conflicts', () => {
    // §4.1 "check same payload digest before returning receipt"; §6.2 "Unknown measurements are null" (Infinity is not)
    const s1 = run(SEED, TM, [{ type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'external', participant: 'P-01', context: 'c' }]).state;
    const runId = lastId(s1);
    const doc = { ...emptyDoc(), state: s1 };
    const obs = (value: number | null): ApplyRequest => ({
      actor: TM, expectedRevision: s1.revision, requestId: 'same-id',
      commands: [{ type: 'entry.add', scope: { betId: 'B-SAT' }, data: { kind: 'observation', runId, value: { kind: 'metric', metricId: 'M1', value, baselineValue: null, note: '' }, provenance: 'measured', sourceExcerpt: '', refs: [] } }],
    });
    const first = applyRequest(doc, obs(null), meta());
    const infinity = JSON.parse('{"v":1e999}').v as number; // how it arrives from an org apply <batch.json>
    expectOrg(() => applyRequest(first.doc, obs(infinity), meta()));
  });

  it('D12 a first-ever requestId that names an Object.prototype member is applied, not rejected as a conflict', () => {
    // §4.1 receipt map "requestId -> revision/result": an unused requestId has no receipt
    for (const requestId of ['constructor', 'toString', '__proto__']) {
      const out = applyRequest({ ...emptyDoc(), state: SEED }, { actor: EXEC, requestId, commands: [submit(ctx('x'), { betId: 'B-SAT', deliverableId: 'D-FLOW' })] }, meta());
      expect(out.replayed).toBe(false);
      expect(out.doc.state.entries).toHaveLength(1);
    }
  });

  it('D13 without a verified timestamp, a ticket that returns to an earlier transition (A->B, B->A, A->B) keeps all three reports', () => {
    // §4.1 "If timestamp missing, dedupe only against the currently observed state; allow legitimate later transitions."
    // Keys as the shell builds them when updatedAt is missing (src/shell/linear.ts dedupeKey: `id:before:after`).
    const t = (b: string, a: string): Command => submit(
      { kind: 'ticket_state', before: { id: 'DRE-7', stateId: b, name: b, type: 'started', updatedAt: null }, after: { id: 'DRE-7', stateId: a, name: a, type: 'started', updatedAt: null } },
      { betId: 'B-SAT', deliverableId: 'D-FLOW' }, `DRE-7:${b}:${a}`,
    );
    let s = run(SEED, EXEC, [t('A', 'B')]).state;
    s = run(s, EXEC, [t('B', 'A')]).state;
    s = run(s, EXEC, [t('A', 'B')]).state;
    expect(s.entries.filter(e => e.data.kind === 'report')).toHaveLength(3);
  });
});

describe('REGRESSION (adversarial review)', () => {
  it('R1 the input state is never mutated, on success or on rejection', () => {
    const before = JSON.stringify(SEED);
    const sat = betOf(SEED, 'B-SAT');
    run(SEED, TM, [{ type: 'bet.put', value: { ...sat, hypothesis: 'h2' }, reason: 'x', sourceIds: [] }]);
    expectOrg(() => run(SEED, TM, [
      { type: 'bet.put', value: { ...sat, hypothesis: 'h3' }, reason: 'x', sourceIds: [] },
      { type: 'node.put', value: node('BAD', 'MISSING'), reason: 'bad', sourceIds: [] },
    ]));
    expect(JSON.stringify(SEED)).toBe(before);
  });

  it('R2 a failed request writes no receipt, so the same requestId can be retried after a fix', () => {
    const doc = { ...emptyDoc(), state: SEED };
    const bad: ApplyRequest = { actor: TM, expectedRevision: 0, requestId: 'retry', commands: [{ type: 'node.put', value: node('X', 'MISSING'), reason: 'r', sourceIds: [] }] };
    expectOrg(() => applyRequest(doc, bad, meta()));
    const fixed: ApplyRequest = { ...bad, commands: [{ type: 'node.put', value: node('X', 'G1'), reason: 'r', sourceIds: [] }] };
    const out = applyRequest(doc, fixed, meta());
    expect(out.replayed).toBe(false);
    expect(out.doc.state.nodes.some(n => n.id === 'X')).toBe(true);
  });

  it('R3 ack rules: non-report target, double ack in one batch, ack of an ack', () => {
    const s1 = run(SEED, EXEC, [submit(ctx('x'), { betId: 'B-SAT', deliverableId: 'D-FLOW' })]).state;
    const rep = lastId(s1);
    expectOrg(() => run(s1, TM, [{ type: 'ack', reportId: rep, disposition: 'applied', summary: 'a' }, { type: 'ack', reportId: rep, disposition: 'recorded', summary: 'b' }]), 'invalid');
    const s2 = run(s1, TM, [{ type: 'ack', reportId: rep, disposition: 'applied', summary: 'a' }]).state;
    expectOrg(() => run(s2, TM, [{ type: 'ack', reportId: lastId(s2), disposition: 'applied', summary: 'ack the ack' }]), 'not_found');
  });

  it('R4 an observation cannot supersede an observation of a different run', () => {
    const s1 = run(SEED, TM, [{ type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'external', participant: 'P-01', context: 'c' }]).state;
    const r1 = lastId(s1);
    const s2 = run(s1, TM, [{ type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'external', participant: 'P-02', context: 'c' }]).state;
    const r2 = lastId(s2);
    const o = (runId: string, supersedesId?: string): Command => ({ type: 'entry.add', scope: { betId: 'B-SAT' }, data: { kind: 'observation', runId, value: { kind: 'other', text: 't' }, provenance: 'observed', sourceExcerpt: '', refs: [], ...(supersedesId ? { supersedesId } : {}) } });
    const s3 = run(s2, TM, [o(r1)]).state;
    expectOrg(() => run(s3, TM, [o(r2, lastId(s3))]), 'invalid');
  });

  it('R5 a run cannot be frozen in the same batch after a material plan edit', () => {
    const sat = betOf(SEED, 'B-SAT');
    expectOrg(() => run(SEED, TM, [
      { type: 'bet.put', value: { ...sat, hypothesis: 'h2' }, reason: 'x', sourceIds: [] },
      { type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'external', participant: 'P', context: 'c' },
    ]), 'invalid');
  });

  it('R6 startSeq is server-assigned and immutable on later puts', () => {
    const sat = betOf(SEED, 'B-SAT');
    const s = run(SEED, TM, [{ type: 'bet.put', value: { ...sat, startSeq: 42, nextAction: 'n' }, reason: 'x', sourceIds: [] }]).state;
    expect(betOf(s, 'B-SAT').startSeq).toBe(sat.startSeq);
  });

  it('R7 a non-tree-manager batch mixing a submit with a canonical command is rejected whole', () => {
    expectOrg(() => reduce(SEED, req(EXEC, [submit(ctx('x'), { betId: 'B-SAT', deliverableId: 'D-FLOW' }), { type: 'entry.add', scope: {}, data: { kind: 'artifact', label: 'a', approach: 'a', refs: [] } }], 0), meta()), 'forbidden');
  });

  it('R8 strict shapes: an extra key on a command or a smuggled entity field in a report is rejected', () => {
    expectOrg(() => run(SEED, EXEC, [{ ...submit(ctx('x'), { betId: 'B-SAT', deliverableId: 'D-FLOW' }), nodes: [] } as unknown as Command]), 'invalid');
    expectOrg(() => run(SEED, EXEC, [submit({ ...ctx('x'), bet: betOf(SEED, 'B-SAT') } as unknown as Report, { betId: 'B-SAT', deliverableId: 'D-FLOW' })]), 'invalid');
  });

  it('R9 an id generator that repeats an existing entry id rejects the batch', () => {
    const s1 = run(SEED, EXEC, [submit(ctx('x'), { betId: 'B-SAT', deliverableId: 'D-FLOW' })]).state;
    const dupId = lastId(s1);
    expectOrg(() => reduce(s1, req(EXEC, [submit(ctx('y'), { betId: 'B-SAT', deliverableId: 'D-FLOW' })]), { at: 't', newId: () => dupId }), 'invalid');
  });

  it('R10 validate flags an observation whose metric id is not in its run snapshot', () => {
    const s1 = run(SEED, TM, [{ type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'external', participant: 'P', context: 'c' }]).state;
    const runId = lastId(s1);
    expectOrg(() => run(s1, TM, [{ type: 'entry.add', scope: { betId: 'B-SAT' }, data: { kind: 'observation', runId, value: { kind: 'metric', metricId: 'M-INVENTED', value: 1, baselineValue: null, note: '' }, provenance: 'measured', sourceExcerpt: '', refs: [] } }]), 'invalid');
    expect(validate(s1)).toEqual([]);
  });
});
