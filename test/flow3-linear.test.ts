// Flow 3: the bet manager links the bet's Linear initiative, explore project and empty results sheet, then each
// deliverable's Linear project and tickets, through plan_patch reports the tree manager applies. Example 08 is the
// worked sequence; it must replay through the real reducer. scripts/live-checks.py `setup` must apply too.
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApplyRequest, Binding, State, type State as StateT } from '../src/core/types';
import { reduce, validate } from '../src/core/reduce';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const seed = State.parse(JSON.parse(readFileSync(join(ROOT, 'examples/seed-state.json'), 'utf8')));
const ApplyBatch = ApplyRequest.omit({ actor: true });
let gen = 0;
const meta = { at: '2026-12-05T12:00:00-08:00', newId: (p: string) => `${p}-${++gen}` };

type Block = { as?: string; id?: string; schema: string; body: any };
function blocks08(): Block[] {
  const lines = readFileSync(join(ROOT, 'examples/08-specify-deliverables.md'), 'utf8').split('\n');
  const out: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== '```json') continue;
    const end = lines.indexOf('```', i + 1);
    const m = /^<!--\s*schema:\s*(.+?)\s*-->$/.exec(lines[i - 1].trim())!;
    const [schema, ...rest] = m[1].split(';').map((s) => s.trim());
    const attrs = Object.fromEntries(rest.map((kv) => { const [k, ...v] = kv.split(':'); return [k.trim(), v.join(':').trim()]; }));
    out.push({ schema, as: attrs.as, id: attrs.id, body: JSON.parse(lines.slice(i + 1, end).join('\n')) });
    i = end;
  }
  return out;
}
const actorOf = (spec: string) => {
  const [role, betId] = spec.split(':');
  return Binding.parse({ sessionId: `fixture-${role}`, role, ...(betId ? { betId } : {}) });
};
function replay08(): { state: StateT; steps: StateT[] } {
  let state: StateT = structuredClone(seed);
  const steps: StateT[] = [];
  for (const b of blocks08().filter((x) => x.as)) {
    const actor = actorOf(b.as!);
    const req = b.schema === 'Report'
      ? { actor, requestId: `r-${steps.length}`, commands: [{ type: 'submit' as const, scope: { betId: actor.betId }, payload: b.body }] }
      : { actor, ...ApplyBatch.parse(b.body) };
    const ids = b.id ? [b.id] : [];
    state = reduce(state, req, { at: meta.at, newId: (p) => ids.shift() ?? meta.newId(p) }).state;
    steps.push(state);
  }
  return { state, steps };
}

describe('example 08: plan_patch carries the Linear links and the tree manager applies them', () => {
  it('has a replayable bet-manager → tree-manager sequence', () => {
    expect(blocks08().filter((b) => b.as).map((b) => `${b.schema}:${b.as}`)).toEqual([
      'Report:bet-manager:B-SAT', 'ApplyBatch:tree-manager', 'Report:bet-manager:B-SAT', 'ApplyBatch:tree-manager',
    ]);
  });

  it('end of exploration: the bet gets its initiative, explore project, explore tickets and empty results sheet; rows stay exploring with one-liners', () => {
    const after1 = replay08().steps[1];
    const sat = after1.bets.find((b) => b.id === 'B-SAT')!;
    expect(sat.linearInitiative?.id).toBe('FIXTURE-I-1');
    expect(sat.exploreProject?.id).toBe('FIXTURE-P-10');
    expect(sat.exploreTickets.map((t) => t.id)).toEqual(['FIXTURE-110']);
    expect(sat.resultsSheetUrl).toMatch(/^https:\/\/claude\.ai\/artifact\//);
    expect(sat.planVersion).toBe(1); // links and one-liners are not a design change
    const rows = after1.deliverables.filter((d) => d.betId === 'B-SAT');
    expect(rows.every((d) => d.status === 'exploring' && d.title.length > 0 && d.linearProject === null)).toBe(true);
  });

  it('then specified rows move to implementing with their Linear project and tickets, and the outcome bet moves to execute', () => {
    const { state } = replay08();
    expect(validate(state)).toEqual([]);
    const sat = state.bets.find((b) => b.id === 'B-SAT')!;
    expect(sat.phase).toBe('execute');
    const byId = (id: string) => state.deliverables.find((d) => d.id === id)!;
    expect(byId('D-FLOW')).toMatchObject({ status: 'implementing', linearProject: { id: 'FIXTURE-P-11' } });
    expect(byId('D-FLOW').tickets.map((t) => t.id)).toEqual(['FIXTURE-101', 'FIXTURE-102']);
    expect(byId('D-PERSON')).toMatchObject({ status: 'implementing', linearProject: { id: 'FIXTURE-P-12' } });
    expect(byId('D-COMM').status).toBe('exploring');
    const acked = state.entries.flatMap((e) => (e.data.kind === 'ack' ? [e.data.reportId] : []));
    expect(acked).toEqual(['E-80', 'E-81']);
  });

  it('the old shape (implementing without a project; execute without a results sheet) is refused by the manager apply', () => {
    const tm = actorOf('tree-manager');
    const flow = seed.deliverables.find((d) => d.id === 'D-FLOW')!;
    const ticket = { id: 'FIXTURE-101', url: 'https://linear.app/fixture/issue/FIXTURE-101', title: 't', nodeIds: ['F1'] };
    expect(() => reduce(seed, { actor: tm, expectedRevision: 0, requestId: 'old', commands: [{ type: 'deliverable.put', value: { ...flow, status: 'implementing', tickets: [ticket] }, reason: 'x', sourceIds: [] }] }, meta)).toThrow(/Linear project/);
    const sat = seed.bets.find((b) => b.id === 'B-SAT')!;
    expect(() => reduce(seed, { actor: tm, expectedRevision: 0, requestId: 'old2', commands: [{ type: 'bet.put', value: { ...sat, phase: 'execute' }, reason: 'x', sourceIds: [] }] }, meta)).toThrow(/results sheet/);
  });
});

describe('scripts/live-checks.py setup', () => {
  const issue = JSON.stringify({ status: 'Canceled', url: 'https://linear.app/daren-dream/issue/DRE-6/x', title: 'DRE-6', history: 12, stateId: 'd56d1a31-53ac-4e39-8c2b-635dd5a1f6fa' });
  const setup = (...args: string[]) => JSON.parse(execFileSync('python3', ['-I', join(ROOT, 'scripts/live-checks.py'), 'setup', 'DRE-6', ...args], { input: issue, encoding: 'utf8' }));
  const apply = (batch: unknown) => reduce(structuredClone({ ...seed, nodes: [], bets: [], deliverables: [] }), { actor: actorOf('tree-manager'), ...ApplyBatch.parse(batch) }, meta).state;

  it('applies through the reducer: a ticket in no project keeps D-LIVE exploring, linked', () => {
    const s = apply(setup());
    expect(s.deliverables[0]).toMatchObject({ id: 'D-LIVE', status: 'exploring', linearProject: null, tickets: [{ id: 'DRE-6' }] });
  });

  it('with a Linear project, D-LIVE is implementing', () => {
    const s = apply(setup(JSON.stringify({ id: 'P-DRE-1', url: 'https://linear.app/daren-dream/project/dream-team-95a7dbae587f', name: 'Dream Team', status: {} })));
    expect(s.deliverables[0]).toMatchObject({ status: 'implementing', linearProject: { id: 'P-DRE-1', name: 'Dream Team' } });
  });
});

describe('a discovered ticket through the real reducer and the tracker', async () => {
  const { discoveredReport, discoveredKey } = await import('../plugin/hooks/messenger-core');
  const { selectBetTracker } = await import('../src/core/select');
  it('the mod\'s context report validates, dedupes, shows as unlinked, and leaves unlinked once the manager links it', () => {
    let s = replay08().state;
    const bm = actorOf('bet-manager:B-SAT');
    const p = { id: 'FIXTURE-P-11', name: 'D-FLOW · the flow', betId: 'B-SAT', deliverableId: 'D-FLOW' };
    const listed = { ticketId: 'FIXTURE-103', url: 'https://linear.app/fixture/issue/FIXTURE-103', title: 'Handle an empty rant' };
    const submit = { type: 'submit' as const, scope: { betId: 'B-SAT' }, payload: discoveredReport(p, listed), dedupeKey: discoveredKey(p.id, listed.ticketId) };
    const first = reduce(s, { actor: bm, requestId: 'd1', commands: [submit] }, meta);
    s = first.state;
    const entry = s.entries.find((e) => e.id === first.result.entryIds[0])!;
    expect(entry.data).toMatchObject({ kind: 'report', dedupeKey: 'linear-discovered:FIXTURE-P-11:FIXTURE-103' });
    const again = reduce(s, { actor: bm, requestId: 'd2', commands: [submit] }, meta);
    expect(again.result.deduped).toEqual([entry.id]);
    const row = () => selectBetTracker(s, 'B-SAT')!.rows.find((r) => r.id === 'D-FLOW')!;
    expect(row().unlinked).toEqual([{ ticketId: 'FIXTURE-103', reportId: entry.id, uri: listed.url }]);
    const flow = s.deliverables.find((d) => d.id === 'D-FLOW')!;
    s = reduce(s, { actor: actorOf('tree-manager'), expectedRevision: s.revision, requestId: 'link', commands: [
      { type: 'deliverable.put', value: { ...flow, tickets: [...flow.tickets, { id: 'FIXTURE-103', url: listed.url, title: listed.title, nodeIds: ['F1'] }] }, reason: 'link discovered ticket', sourceIds: [entry.id] },
      { type: 'ack', reportId: entry.id, disposition: 'applied', summary: 'FIXTURE-103 linked to D-FLOW' },
    ] }, meta).state;
    expect(row().unlinked).toEqual([]);
    expect(row().tickets.map((t) => t.id)).toContain('FIXTURE-103');
  });
});
