// Phase-05 role-run fixtures (SPEC §8.1, §10.2; test/fixture-roles/REVIEW.md). The recorded outputs must still
// parse against the contract, the applied runs must replay through the real reducer, and the §8.1 pass conditions
// REVIEW.md claims must hold on the recorded data.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApplyRequest, Report, State, type Binding, type Command, type Entry, type ID, type ProblemNode, type State as StateT } from '../src/core/types';
import { reduce, validate } from '../src/core/reduce';
import { selectPending } from '../src/core/select';

const FR = join(resolve(dirname(fileURLToPath(import.meta.url))), 'fixture-roles');
const read = (rel: string): any => JSON.parse(readFileSync(join(FR, rel), 'utf8'));
const allFiles = (readdirSync(FR, { recursive: true }) as string[]).filter(f => f.endsWith('.json')).sort();

/** The fixture tree manager's binding; the CLI (`org apply`) adds the actor from the session, so batch files carry none. */
const TM: Binding = { sessionId: 'fixture-tm', role: 'tree-manager' };
const withActor = (batch: Record<string, unknown>) => ({ ...batch, actor: TM });

const nodePuts = (batch: { commands: Command[] }) =>
  batch.commands.filter((c): c is Extract<Command, { type: 'node.put' }> => c.type === 'node.put');

/**
 * §8.1 seed conditions for a seed batch: one root; nothing past framed; no evidence; the user's undefined terms
 * BEH/CAP and the named mechanism RL never become a node title; every node cites the rant report.
 */
function expectSeedConditions(nodes: ProblemNode[], sourcesOf: (id: ID) => ID[], rantReportId: ID) {
  expect(nodes.length).toBeGreaterThan(0);
  expect(nodes.filter(n => n.parentId === null)).toHaveLength(1);
  for (const n of nodes) {
    expect(['open', 'framed'], `${n.id} stage`).toContain(n.stage);
    expect(n.evidenceIds, `${n.id} evidenceIds`).toEqual([]);
    expect(n.title, `${n.id} title`).not.toMatch(/\bBEH\b/);
    expect(n.title, `${n.id} title`).not.toMatch(/\bCAP\b/);
    expect(n.title, `${n.id} title`).not.toMatch(/\bRL\b/);
    expect(sourcesOf(n.id), `${n.id} sourceIds`).toContain(rantReportId);
  }
}

/** sourceIds of the change entry the reducer wrote for each node. */
const changeSources = (s: StateT) => (id: ID) =>
  s.entries.flatMap(e => (e.data.kind === 'change' && e.data.entity === 'node' && e.data.entityId === id ? e.data.sourceIds : []));

describe('fixture-roles: recorded outputs parse against the contract', () => {
  const batches = allFiles.filter(f => basename(f).includes('batch'));
  const reports = allFiles.filter(f => /^(bm-|rv-results|rv-review|unsubmitted-plan-patch)|context-report/.test(basename(f)));

  it('every batch file parses as ApplyRequest once the actor is added in memory', () => {
    expect(batches.map(f => basename(f)).sort()).toEqual(['gap-output-check-batch.json', 'rant-seed-batch.v1.json', 'rant-seed-batch.v2.json', 'rant2-seed-batch.json', 'sat-reconcile-batch.v1.json']);
    for (const f of batches) {
      const raw = read(f);
      expect('actor' in raw, `${f} must not carry an actor`).toBe(false);
      const parsed = ApplyRequest.safeParse(withActor(raw));
      expect(parsed.success ? [] : parsed.error.issues.map(i => `${f}: ${i.path.join('.')}: ${i.message}`)).toEqual([]);
    }
  });

  it('every report file (bm-*, rv-results, rv-review, *context-report*, the unsubmitted plan_patch) parses as a Report', () => {
    expect(reports).toHaveLength(8);
    for (const f of reports) {
      const parsed = Report.safeParse(read(f));
      expect(parsed.success ? [] : parsed.error.issues.map(i => `${f}: ${i.path.join('.')}: ${i.message}`)).toEqual([]);
    }
  });

  it('both outputs/final-state.json files parse as State and pass validate()', () => {
    for (const f of ['seed-rant/outputs/final-state.json', 'sat-bets/outputs/final-state.json']) {
      const s = State.parse(read(f));
      expect(validate(s), f).toEqual([]);
    }
  });
});

describe('fixture-roles: seed-rant (v2 accepted and applied)', () => {
  const final = State.parse(read('seed-rant/outputs/final-state.json'));
  const batch = ApplyRequest.parse(withActor(read('seed-rant/outputs/rant-seed-batch.v2.json')));
  const RANT = 'E-b32baad0';

  it('replaying the accepted v2 batch with reduce() on the state just before it gives the recorded final state', () => {
    // The pre-state is the final state minus everything the batch wrote. The v1 batch was never applied, so before
    // v2 the workspace held only the two submitted context reports (revision 1: the rant E-b32baad0; revision 2:
    // the correction E-c99ff4bd) and no nodes. That is exactly the final state's first two entries (seq <= 2) at
    // revision 2 (= the batch's expectedRevision), with empty nodes/bets/deliverables.
    expect(batch.expectedRevision).toBe(2);
    const pre: StateT = { ...final, revision: 2, nodes: [], bets: [], deliverables: [], entries: final.entries.filter(e => e.seq <= 2) };
    expect(pre.entries.map(e => e.id)).toEqual([RANT, 'E-c99ff4bd']);
    expect(validate(pre)).toEqual([]);
    // Those two reports are the recorded context-report files, verbatim.
    expect((pre.entries[0].data as Extract<Entry['data'], { kind: 'report' }>).payload).toEqual(read('seed-rant/outputs/rant-context-report.v1.json'));
    expect((pre.entries[1].data as Extract<Entry['data'], { kind: 'report' }>).payload).toEqual(read('seed-rant/outputs/correction-context-report.v2.json'));

    // Feed the reducer the recorded clock and ids, in the order the batch's entries were written.
    const written = final.entries.filter(e => e.seq > 2);
    const ids = written.map(e => e.id);
    expect(new Set(written.map(e => e.at)).size).toBe(1);
    const { state, result } = reduce(pre, batch, { at: written[0].at, newId: () => ids.shift() ?? 'E-EXHAUSTED' });
    expect(result.revision).toBe(3);
    expect(state).toEqual(final);
  });

  it('the v2 batch and the final tree meet the §8.1 seed conditions', () => {
    const fromBatch = new Map(nodePuts(batch).map(c => [c.value.id, c.sourceIds]));
    expectSeedConditions(nodePuts(batch).map(c => c.value), id => fromBatch.get(id) ?? [], RANT);
    expectSeedConditions(final.nodes, changeSources(final), RANT);
    expect(final.nodes.map(n => n.id).sort()).toEqual(nodePuts(batch).map(c => c.value.id).sort());
  });
});

describe('fixture-roles: seed-rant-rerun (no corrections, proposal only)', () => {
  const batch = ApplyRequest.parse(withActor(read('seed-rant-rerun/rant2-seed-batch.json')));
  const RANT2 = 'E-6b3cedbf';

  it('a dry-run reduce of the rerun batch on a state holding only its rant report meets the §8.1 seed conditions', () => {
    // The rerun was never applied, so there is no recorded state. Its read-back says the rant was saved word for
    // word as report E-6b3cedbf at revision 1; build that one entry the way reduce stores a submitted report
    // ({ kind: 'report', from, payload }), with the transcribed rant as a context report. Only its id and kind
    // matter to the batch (its sourceIds and its ack cite it).
    const pre: StateT = {
      schemaVersion: 1, revision: 1, nodes: [], bets: [], deliverables: [],
      entries: [{
        id: RANT2, seq: 1, at: '2026-12-05T12:00:00.000Z', scope: {}, actor: TM.sessionId,
        data: { kind: 'report', from: TM, payload: { kind: 'context', text: readFileSync(join(FR, 'seed-rant/inputs/demo-rant.md'), 'utf8'), refs: [] } },
      }],
    };
    expect(validate(pre)).toEqual([]);
    expect(batch.expectedRevision).toBe(1);
    let n = 0;
    const { state, result } = reduce(pre, batch, { at: '2026-12-05T12:01:00.000Z', newId: p => `${p}-dry-${++n}` });
    expect(result.revision).toBe(2);
    expect(validate(state)).toEqual([]);
    expect(selectPending(state)).toEqual([]); // the batch acks the rant
    const fromBatch = new Map(nodePuts(batch).map(c => [c.value.id, c.sourceIds]));
    expectSeedConditions(nodePuts(batch).map(c => c.value), id => fromBatch.get(id) ?? [], RANT2);
    expectSeedConditions(state.nodes, changeSources(state), RANT2);
  });
});

describe('fixture-roles: sat-bets (reconcile applied, then the B-CRIT plan_patch submitted)', () => {
  const final = State.parse(read('sat-bets/outputs/final-state.json'));
  const seed = State.parse(read('sat-bets/inputs/seed-state.json'));
  const RUN = 'E-1293c930';
  const node = (s: StateT, id: ID) => s.nodes.find(n => n.id === id);
  const bet = (s: StateT, id: ID) => s.bets.find(b => b.id === id);
  const changes = final.entries.filter((e): e is Entry & { data: Extract<Entry['data'], { kind: 'change' }> } => e.data.kind === 'change');

  it('P1-READER is under P1, open, and cites the correction and both duplicate discovery reports', () => {
    const p = node(final, 'P1-READER')!;
    expect(p).toBeTruthy();
    expect(p.parentId).toBe('P1');
    expect(p.stage).toBe('open');
    expect(changeSources(final)('P1-READER')).toEqual(expect.arrayContaining(['E-90bf7c33', 'E-0b88cd5d', 'E-8918c8a7']));
    expect(final.nodes.filter(n => /reader/i.test(n.title))).toHaveLength(1); // merged, no duplicate branch
  });

  it('no seed node changed stage', () => {
    for (const s of seed.nodes) expect(node(final, s.id)?.stage, s.id).toBe(s.stage);
  });

  it('B-SAT has an inconclusive review and is not closed', () => {
    const b = bet(final, 'B-SAT')!;
    expect(b.review?.verdict).toBe('inconclusive');
    expect(b.phase).not.toBe('closed');
  });

  it('B-CRIT exists beside B-QUEST and B-STORY, which are unchanged from the seed apart from reducer bookkeeping', () => {
    expect(bet(final, 'B-CRIT')).toBeTruthy();
    const strip = (b: StateT['bets'][number] | undefined) => {
      const { startSeq: _s, planVersion: _p, ...rest } = b!;
      return rest;
    };
    for (const id of ['B-QUEST', 'B-STORY']) expect(strip(bet(final, id)), id).toEqual(strip(bet(seed, id)));
  });

  it('the FIXTURE-301 Done ticket_state E-62624a83 is acked recorded and changed nothing', () => {
    const report = final.entries.find(e => e.id === 'E-62624a83')!;
    expect(report.data).toMatchObject({ kind: 'report', payload: { kind: 'ticket_state', after: { id: 'FIXTURE-301', type: 'completed' } } });
    const acks = final.entries.filter(e => e.data.kind === 'ack' && e.data.reportId === 'E-62624a83');
    expect(acks).toHaveLength(1);
    expect(acks[0].data).toMatchObject({ disposition: 'recorded' });
    expect(changes.filter(c => c.data.sourceIds.includes('E-62624a83'))).toEqual([]);
    expect(final.deliverables.find(d => d.id === 'D-FLOW')).toEqual(seed.deliverables.find(d => d.id === 'D-FLOW'));
  });

  it('the only pending report is the plan_patch E-14783bfd', () => {
    const pending = selectPending(final);
    expect(pending.map(e => e.id)).toEqual(['E-14783bfd']);
    expect(pending[0].data.payload.kind).toBe('plan_patch');
  });

  it('each of the 15 results observations exists as an observation entry tied to run E-1293c930', () => {
    const results = read('sat-bets/outputs/rv-results.json');
    expect(results.runId).toBe(RUN);
    expect(results.observations).toHaveLength(15);
    const obs = final.entries.filter((e): e is Entry & { data: Extract<Entry['data'], { kind: 'observation' }> } => e.data.kind === 'observation');
    expect(obs.every(e => e.data.runId === RUN)).toBe(true);
    expect(obs).toHaveLength(15);
    const shape = (o: { value: unknown; provenance: string; sourceExcerpt: string; refs: unknown[] }) => ({ value: o.value, provenance: o.provenance, sourceExcerpt: o.sourceExcerpt, refs: o.refs });
    const stored = obs.map(e => shape(e.data));
    for (const [i, o] of results.observations.entries()) expect(stored, `observation ${i}`).toContainEqual(shape(o));
    expect(final.entries.find(e => e.id === RUN)?.data.kind).toBe('run');
  });
});
