// Flow 2: the bet manager's skills and worked examples teach a vague one-liner start and reading prototypes as
// code (what exists) plus the user's own transcript turns (intent). Shapes are checked by examples.test.ts;
// this file checks that the teaching is there.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Report, State, type Report as ReportT } from '../src/core/types';

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const SEED = State.parse(JSON.parse(read('examples/seed-state.json')));
const reports = (file: string): ReportT[] =>
  [...read(file).matchAll(/<!-- schema: Report[^>]*-->\n```json\n([\s\S]*?)\n```/g)].map((m) => Report.parse(JSON.parse(m[1])));

describe('shape-bet / explore-bet / bet-manager teach flow 2', () => {
  it('shape-bet starts vague: a one-line hypothesis and one-liner row titles, exploring, specs empty', () => {
    const t = read('.claude/skills/shape-bet/SKILL.md');
    expect(t).toMatch(/one-line hypothesis/);
    expect(t).toMatch(/one-liner `title`/);
    expect(t).toMatch(/`exploring`/);
    expect(t).toMatch(/proposed/);
  });
  it('explore-bet reads code for what exists and the user turns of the transcripts for intent', () => {
    const t = read('.claude/skills/explore-bet/SKILL.md');
    expect(t).toContain('"type":"user"');
    expect(t).toContain('~/.claude/projects/');
    expect(t).toMatch(/tool_result/);
    expect(t).toMatch(/Claude's replies show only what was built/);
    expect(t).toMatch(/`context` report quoting the user's words/);
    expect(t).toMatch(/real users/);
  });
  it('the bet-manager role names the one-liner start and the transcript as intent', () => {
    const t = read('.claude/agents/bet-manager.md');
    expect(t).toMatch(/starts as one-liners/);
    expect(t).toMatch(/transcripts are its intent/);
  });
});

describe('worked examples', () => {
  it('06 opens with a proposal of one-liners only: titles, empty specs, acceptance and protocol', () => {
    const p = reports('examples/06-shape-bet.md').find((r) => r.kind === 'bet_proposal' && r.bet.id === 'B-RANT');
    expect(p?.kind).toBe('bet_proposal');
    if (p?.kind !== 'bet_proposal') return;
    expect(p.bet.protocol).toEqual({ task: '', baseline: '', successCriterion: '', questions: [], metrics: [] });
    expect(p.deliverables.map((d) => d.spec.kind).sort()).toEqual(['communication', 'cta', 'flow', 'person']);
    for (const d of p.deliverables) {
      expect(d.title.length, d.id).toBeGreaterThan(0);
      expect(d.status).toBe('exploring');
      expect(d.acceptance).toEqual([]);
      expect(Object.values(d.spec).filter((v) => typeof v === 'string' && v !== d.spec.kind && v !== '')).toEqual([]);
    }
  });
  it('07 quotes the user turns of a transcript in a context report and sharpens one-liners in a plan_patch', () => {
    const rs = reports('examples/07-explore-bet.md');
    const ctx = rs.find((r) => r.kind === 'context' && r.refs.some((x) => x.uri.endsWith('.jsonl')));
    expect(ctx, 'context report citing a .jsonl transcript').toBeTruthy();
    const patch = rs.find((r) => r.kind === 'plan_patch' && r.deliverables.some((d) => d.title));
    expect(patch?.kind).toBe('plan_patch');
    if (patch?.kind !== 'plan_patch') return;
    for (const d of patch.deliverables) {
      const before = SEED.deliverables.find((x) => x.id === d.id)!;
      expect({ ...d, title: before.title }, `${d.id}: only the title changes`).toEqual(before);
    }
  });
});
