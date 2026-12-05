// Every contract-shaped JSON block in examples/*.md must parse against src/core/types.ts (the contract wins).
// Convention: the line before each ```json fence is `<!-- schema: <Name>[; as: role[:bet[:deliverable]]][; id: E-n][; ids: E-a,E-b] -->`.
// Blocks carrying `as:` are replayed in file order through the real reducer, starting from examples/seed-state.json.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  ApplyRequest,
  Bet,
  Binding,
  Deliverable,
  Observation,
  ProblemNode,
  Report,
  State,
  type Command,
  type Report as ReportT,
  type State as StateT,
} from '../src/core/types';
import { reduce, validate } from '../src/core/reduce';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EX = join(ROOT, 'examples');

/** A CLI batch file (`org apply <batch.json>`): an ApplyRequest without `actor` (CONTRACTS.md). */
const ApplyBatch = ApplyRequest.omit({ actor: true });

const SCHEMAS: Record<string, z.ZodTypeAny> = { Report, ApplyBatch, ProblemNode, Bet, Deliverable, Observation, State };

type Block = { file: string; line: number; label: string; attrs: Record<string, string>; schema: string; raw: string };

function blocks(file: string): { labeled: Block[]; unlabeled: number[] } {
  const lines = readFileSync(join(EX, file), 'utf8').split('\n');
  const labeled: Block[] = [];
  const unlabeled: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^```json\s*$/.test(lines[i])) continue;
    const end = lines.indexOf('```', i + 1);
    if (end < 0) throw new Error(`${file}:${i + 1}: unterminated json fence`);
    const raw = lines.slice(i + 1, end).join('\n');
    const prev = lines[i - 1] ?? '';
    const m = /^<!--\s*schema:\s*(.+?)\s*-->$/.exec(prev.trim());
    if (!m) unlabeled.push(i + 1);
    else {
      const [schema, ...rest] = m[1].split(';').map(s => s.trim());
      const attrs = Object.fromEntries(rest.map(kv => kv.split(':').map(s => s.trim())).map(([k, ...v]) => [k, v.join(':')]));
      labeled.push({ file, line: i + 1, label: m[1], attrs, schema, raw });
    }
    i = end;
  }
  return { labeled, unlabeled };
}

const files = readdirSync(EX).filter(f => f.endsWith('.md')).sort();
const all = files.flatMap(f => blocks(f).labeled);
const seed = State.parse(JSON.parse(readFileSync(join(EX, 'seed-state.json'), 'utf8')));

// ---------------------------------------------------------------- reference helpers

const seedNodes = new Set(seed.nodes.map(n => n.id));
const seedBets = new Set(seed.bets.map(b => b.id));
const seedDeliverables = new Set(seed.deliverables.map(d => d.id));
const bSat = seed.bets.find(b => b.id === 'B-SAT')!;

/** Node/bet/deliverable/question/metric IDs a contract object refers to. */
function refs(schema: string, v: any): { nodes: string[]; bets: string[]; deliverables: string[]; questions: string[]; metrics: string[]; defines: { nodes: string[]; bets: string[]; deliverables: string[] } } {
  const out = { nodes: [] as string[], bets: [] as string[], deliverables: [] as string[], questions: [] as string[], metrics: [] as string[], defines: { nodes: [] as string[], bets: [] as string[], deliverables: [] as string[] } };
  const node = (n: any) => {
    out.defines.nodes.push(n.id);
    if (n.parentId) out.nodes.push(n.parentId);
    out.nodes.push(...n.dependsOnIds);
  };
  const bet = (b: any) => {
    out.defines.bets.push(b.id);
    out.nodes.push(b.rootId, b.targetNodeId, ...b.scopeNodeIds);
    if (b.kind === 'output' && b.supportsDeliverableId) out.deliverables.push(b.supportsDeliverableId);
  };
  const deliverable = (d: any) => {
    out.defines.deliverables.push(d.id);
    out.bets.push(d.betId);
    for (const t of d.tickets) out.nodes.push(...t.nodeIds);
    if (d.spec.kind === 'flow') out.nodes.push(...d.spec.solutions.map((s: any) => s.nodeId));
  };
  const obs = (o: any) => {
    if (o.kind === 'question') out.questions.push(o.questionId);
    if (o.kind === 'metric') out.metrics.push(o.metricId);
  };
  const scope = (s: any) => {
    if (s?.nodeId) out.nodes.push(s.nodeId);
    if (s?.rootId) out.nodes.push(s.rootId);
    if (s?.betId) out.bets.push(s.betId);
    if (s?.deliverableId) out.deliverables.push(s.deliverableId);
  };
  const report = (r: ReportT) => {
    if (r.kind === 'bet_proposal') {
      bet(r.bet);
      r.deliverables.forEach(deliverable);
    }
    if (r.kind === 'plan_patch') r.deliverables.forEach(deliverable);
    if (r.kind === 'results') r.observations.forEach(o => obs(o.value));
    if (r.kind === 'run_request') for (const o of r.artifactOverrides ?? []) out.deliverables.push(o.deliverableId);
  };
  if (schema === 'ProblemNode') node(v);
  if (schema === 'Bet') bet(v);
  if (schema === 'Deliverable') deliverable(v);
  if (schema === 'Observation') obs(v);
  if (schema === 'Report') report(v);
  if (schema === 'ApplyBatch')
    for (const c of v.commands as Command[]) {
      if (c.type === 'node.put') node(c.value);
      if (c.type === 'bet.put') bet(c.value);
      if (c.type === 'deliverable.put') deliverable(c.value);
      if (c.type === 'submit') {
        scope(c.scope);
        report(c.payload);
      }
      if (c.type === 'entry.add') {
        scope(c.scope);
        if (c.data.kind === 'observation') obs(c.data.value);
      }
      if (c.type === 'run.freeze') out.bets.push(c.betId);
    }
  return out;
}

// ---------------------------------------------------------------- tests

describe('examples: labeling', () => {
  for (const f of files) {
    it(`${f}: every json block is labeled with a known schema`, () => {
      const { labeled, unlabeled } = blocks(f);
      expect(unlabeled, `unlabeled json blocks at lines ${unlabeled.join(', ')}`).toEqual([]);
      for (const b of labeled) expect(Object.keys(SCHEMAS), `${f}:${b.line} ${b.label}`).toContain(b.schema);
    });
  }

  it('the examples contain at least twenty contract blocks', () => {
    expect(all.length).toBeGreaterThanOrEqual(20);
  });
});

describe('examples: every block parses against src/core/types.ts', () => {
  for (const b of all) {
    it(`${b.file}:${b.line} ${b.schema}`, () => {
      let value: unknown;
      expect(() => (value = JSON.parse(b.raw)), 'valid JSON').not.toThrow();
      const r = SCHEMAS[b.schema].safeParse(value);
      expect(r.success ? [] : r.error.issues.map(i => `${i.path.join('.')}: ${i.message}`)).toEqual([]);
    });
  }
});

describe('examples: schemas are strict (negative control)', () => {
  for (const name of Object.keys(SCHEMAS)) {
    const sample = all.find(b => b.schema === name);
    if (!sample) continue;
    it(`${name} rejects an unknown key`, () => {
      const v = JSON.parse(sample.raw);
      expect(SCHEMAS[name].safeParse(v).success).toBe(true);
      expect(SCHEMAS[name].safeParse({ ...v, notInContract: 1 }).success).toBe(false);
    });
  }
  it('ApplyBatch rejects a batch carrying actor (the CLI supplies it from the binding)', () => {
    const v = JSON.parse(all.find(b => b.schema === 'ApplyBatch')!.raw);
    expect(ApplyBatch.safeParse({ ...v, actor: { sessionId: 's', role: 'tree-manager' } }).success).toBe(false);
  });
});

describe('examples: SPEC rules the schema cannot express', () => {
  for (const b of all.filter(x => x.schema === 'ApplyBatch')) {
    it(`${b.file}:${b.line} carries expectedRevision (it mutates canonical state)`, () => {
      const v = JSON.parse(b.raw);
      const mutates = v.commands.some((c: Command) => c.type !== 'submit');
      if (mutates) expect(typeof v.expectedRevision).toBe('number');
    });
  }

  for (const b of all) {
    it(`${b.file}:${b.line} refers only to fixture nodes, bets, deliverables, questions and metrics`, () => {
      const r = refs(b.schema, JSON.parse(b.raw));
      const fileDefs = all.filter(x => x.file === b.file).map(x => refs(x.schema, JSON.parse(x.raw)).defines);
      const nodes = new Set([...seedNodes, ...fileDefs.flatMap(d => d.nodes)]);
      const bets = new Set([...seedBets, ...fileDefs.flatMap(d => d.bets)]);
      const dels = new Set([...seedDeliverables, ...fileDefs.flatMap(d => d.deliverables)]);
      for (const n of r.nodes) expect(nodes.has(n), `node ${n}`).toBe(true);
      for (const x of r.bets) expect(bets.has(x), `bet ${x}`).toBe(true);
      for (const x of r.deliverables) expect(dels.has(x), `deliverable ${x}`).toBe(true);
      for (const q of r.questions) expect(bSat.protocol.questions.map(x => x.id), `question ${q}`).toContain(q);
      for (const m of r.metrics) expect(bSat.protocol.metrics.map(x => x.id), `metric ${m}`).toContain(m);
    });
  }

  it('deliverables in a bet_proposal or plan_patch belong to that bet', () => {
    for (const b of all.filter(x => x.schema === 'Report')) {
      const r = JSON.parse(b.raw) as ReportT;
      if (r.kind === 'bet_proposal') for (const d of r.deliverables) expect(d.betId, `${b.file}:${b.line}`).toBe(r.bet.id);
      if (r.kind === 'plan_patch') {
        const betIds = new Set(r.deliverables.map(d => d.betId));
        expect(betIds.size, `${b.file}:${b.line} plan_patch spans one bet`).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('examples: coverage of what the skills tell roles to submit and apply', () => {
  const reports = all.filter(b => b.schema === 'Report').map(b => (JSON.parse(b.raw) as ReportT).kind);
  const commands = all.filter(b => b.schema === 'ApplyBatch').flatMap(b => (JSON.parse(b.raw).commands as Command[]).map(c => c.type));
  const entryKinds = all.filter(b => b.schema === 'ApplyBatch').flatMap(b => (JSON.parse(b.raw).commands as Command[]).flatMap(c => (c.type === 'entry.add' ? [c.data.kind] : [])));
  for (const k of ['context', 'bet_proposal', 'plan_patch', 'ticket_state', 'work', 'prototype_review', 'run_request', 'results', 'review'] as const)
    it(`a ${k} report is shown`, () => expect(reports).toContain(k));
  for (const t of ['node.put', 'bet.put', 'deliverable.put', 'entry.add', 'run.freeze', 'ack'] as const)
    it(`a ${t} command is shown`, () => expect(commands).toContain(t));
  for (const k of ['artifact', 'artifact_review', 'observation'] as const)
    it(`an entry.add of ${k} is shown`, () => expect(entryKinds).toContain(k));
});

describe('examples/seed-state.json', () => {
  it('parses as State', () => {
    expect(State.safeParse(JSON.parse(readFileSync(join(EX, 'seed-state.json'), 'utf8'))).success).toBe(true);
  });
  it('passes the reducer invariants (validate)', () => {
    expect(validate(seed)).toEqual([]);
  });
  it('holds no results, runs, entries or completed tickets (fixture rule, SPEC §1)', () => {
    expect(seed.entries).toEqual([]);
    expect(seed.bets.every(b => b.review === null && b.phase !== 'closed')).toBe(true);
    expect(seed.deliverables.every(d => d.tickets.length === 0 && d.status !== 'ready')).toBe(true);
    expect(seed.nodes.every(n => ['open', 'framed'].includes(n.stage) && n.evidenceIds.length === 0)).toBe(true);
  });
  it('has concurrent outcome and output bets, with outcome rows person/communication/flow/cta', () => {
    expect(seed.bets.filter(b => b.kind === 'outcome').length).toBeGreaterThanOrEqual(1);
    expect(seed.bets.filter(b => b.kind === 'output').length).toBeGreaterThanOrEqual(1);
    const kinds = seed.deliverables.filter(d => d.betId === 'B-SAT').map(d => d.spec.kind).sort();
    expect(kinds).toEqual(['communication', 'cta', 'flow', 'person']);
  });
});

// ---------------------------------------------------------------- replay

function actorOf(spec: string): z.infer<typeof Binding> {
  const [role, betId, deliverableId] = spec.split(':');
  return Binding.parse({ sessionId: `fixture-${role}`, role, ...(betId ? { betId } : {}), ...(deliverableId ? { deliverableId } : {}) });
}

/** Replay a file's `as:`-labeled blocks in order; `id:`/`ids:` fix the entry IDs the reducer assigns first. */
function replay(file: string, onStep?: (b: Block, before: StateT, after: StateT, entryIds: string[], ids: string[]) => void): StateT {
  let state: StateT = structuredClone(seed);
  let gen = 0;
  for (const b of blocks(file).labeled.filter(x => x.attrs.as)) {
    const actor = actorOf(b.attrs.as);
    const body = JSON.parse(b.raw);
    const ids = b.attrs.id ? [b.attrs.id] : (b.attrs.ids ?? '').split(',').map(s => s.trim()).filter(Boolean);
    const scope = { ...(actor.betId ? { betId: actor.betId } : {}), ...(actor.deliverableId ? { deliverableId: actor.deliverableId } : {}) };
    const request = b.schema === 'Report'
      ? { actor, requestId: `replay-${b.line}`, commands: [{ type: 'submit' as const, scope, payload: body }] }
      : { actor, ...body };
    const queue = [...ids];
    const out = reduce(state, request, { at: '2026-12-05T12:00:00-08:00', newId: (p: string) => queue.shift() ?? `${p}-gen-${++gen}` });
    onStep?.(b, state, out.state, out.result.entryIds, ids);
    state = out.state;
  }
  return state;
}

describe('examples: replayable sequences run through the reducer on seed-state.json', () => {
  const replayFiles = files.filter(f => blocks(f).labeled.some(b => b.attrs.as));
  it('at least one example is replayable', () => expect(replayFiles.length).toBeGreaterThanOrEqual(1));
  for (const f of replayFiles) {
    it(`${f} replays in order without rejection`, () => {
      const final = replay(f, (b, before, after, entryIds, ids) => {
        expect(after.revision, `${f}:${b.line} committed`).toBe(before.revision + 1);
        for (const id of ids) expect(entryIds, `${f}:${b.line} assigns ${id}`).toContain(id);
      });
      expect(validate(final)).toEqual([]);
      expect(State.safeParse(final).success, 'final state parses as State (entries included)').toBe(true);
    });
  }

  it('03: a stage change citing only the ticket_state report is rejected (progress is not evidence)', () => {
    const state = replay('03-reconcile-tree.md');
    const f1 = { ...state.nodes.find(n => n.id === 'F1')!, stage: 'supported' as const, evidenceIds: ['E-21'] };
    const actor = actorOf('tree-manager');
    expect(() => reduce(state, { actor, expectedRevision: state.revision, requestId: 'neg', commands: [{ type: 'node.put', value: f1, reason: 'Done ticket', sourceIds: ['E-21'] }] }, { at: 'x', newId: p => `${p}-neg` })).toThrow();
  });

  it('03: the Done ticket promotes nothing past prototyped, the flow row is not ready, other bets are untouched', () => {
    const state = replay('03-reconcile-tree.md');
    expect(state.nodes.find(n => n.id === 'F1')!.stage).toBe('prototyped');
    expect(state.nodes.map(n => n.id), 'no duplicate branch: P1 enriched, no new node').toEqual(seed.nodes.map(n => n.id));
    expect(state.nodes.find(n => n.id === 'P1')!.candidateSolution).toBe('Ask questions whose answer affects the draft.');
    expect(state.nodes.filter(n => n.id !== 'F1').every(n => ['open', 'framed'].includes(n.stage))).toBe(true);
    expect(state.deliverables.find(d => d.id === 'D-FLOW')!.status).not.toBe('ready');
    expect(state.bets.find(b => b.id === 'B-QUEST')).toEqual(seed.bets.find(b => b.id === 'B-QUEST'));
    expect(state.bets.find(b => b.id === 'B-STORY')).toEqual(seed.bets.find(b => b.id === 'B-STORY'));
    // the user correction E-25 stays pending until the user confirms the structural change
    const acked = new Set(state.entries.flatMap(e => (e.data.kind === 'ack' ? [e.data.reportId] : [])));
    expect(['E-21', 'E-22', 'E-23'].every(id => acked.has(id))).toBe(true);
    expect(acked.has('E-25')).toBe(false);
  });
});
