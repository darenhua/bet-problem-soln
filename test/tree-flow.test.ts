// Flow 1, tree alignment: the tree-manager start prompt, the codebase read and what the page shows per goal.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import seed from '../examples/seed-state.json';
import { State as StateSchema, type Binding, type State } from '../src/core/types';
import { reduce, validate } from '../src/core/reduce';
import { renderStartPrompt, selectPending, type PromptInput } from '../src/core/select';
import { belowText, selectProgress, treeStageText } from '../src/core/progress';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Tree } from '../src/ui/App';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

const WS = '/data/my ws';
const ORG = '/opt/organizer/bin/org';
const base = (): State => StateSchema.parse(structuredClone(seed));
const empty = (): State => ({ ...base(), nodes: [], bets: [], deliverables: [] });

describe('tree-manager start prompt', () => {
  for (const purpose of ['seed', 'correction', 'reconcile'] as const) {
    it(`${purpose}: names submit by absolute path, so the rant and each correction can be preserved from any cwd`, () => {
      const p = renderStartPrompt(purpose === 'seed' ? empty() : base(), { role: 'tree-manager', purpose, workspacePath: WS, orgBin: ORG, ...(purpose === 'correction' ? { nodeId: 'P1' } : {}) });
      expect(p).toContain(`${ORG} submit <report.json> --workspace '${WS}'`);
    });

    it(`${purpose}: says how to read a codebase: code is what exists, the user's own transcript turns are intent`, () => {
      const p = renderStartPrompt(purpose === 'seed' ? empty() : base(), { role: 'tree-manager', purpose, workspacePath: WS, orgBin: ORG });
      expect(p).toMatch(/read my codebase at <path>/);
      expect(p).toContain('node /opt/organizer/scripts/user-turns.mjs <path>');
      expect(p).toMatch(/never (the user's )?intent/i);
      expect(p).toMatch(/context report/);
    });
  }

  it('without orgBin the helper falls back to the workspace (the organizer repo itself)', () => {
    const p = renderStartPrompt(base(), { role: 'tree-manager', workspacePath: '/repo', purpose: 'reconcile' });
    expect(p).toContain('cd /repo && node scripts/user-turns.mjs <path>');
    expect(p).toContain('cd /repo && bin/org submit <report.json>');
  });

  it('other roles get neither line (the bet manager reads prototypes with the same helper, but only when exploring)', () => {
    const p = renderStartPrompt(base(), { role: 'bet-manager', purpose: 'refine-plan', workspacePath: WS, orgBin: ORG, betId: 'B-SAT' });
    expect(p).not.toContain('user-turns.mjs');
    expect(p).not.toContain('Codebase:');
    expect(renderStartPrompt(base(), { role: 'bet-manager', purpose: 'explore', workspacePath: WS, orgBin: ORG, betId: 'B-SAT' })).toContain('/opt/organizer/scripts/user-turns.mjs');
  });
});

/** Replays an example's `as: tree-manager` blocks on seed-state (ids from `id:`), like test/examples.test.ts. */
function replayTreeManager(file: string): State {
  const text = read(file);
  const actor: Binding = { sessionId: 'fixture-tree-manager', role: 'tree-manager' };
  let state = base();
  let n = 0;
  for (const m of text.matchAll(/<!-- schema: (Report|ApplyBatch); as: tree-manager(?:; id: ([\w-]+))? -->\n```json\n([\s\S]*?)\n```/g)) {
    const body = JSON.parse(m[3]);
    const ids = m[2] ? [m[2]] : [];
    const request = m[1] === 'Report' ? { actor, requestId: `r-${++n}`, commands: [{ type: 'submit' as const, scope: {}, payload: body }] } : { actor, ...body };
    state = reduce(state, request, { at: '2026-12-05T12:00:00Z', newId: (p: string) => ids.shift() ?? `${p}-gen-${++n}` }).state;
  }
  return state;
}

describe('read my codebase (examples/01)', () => {
  const state = replayTreeManager('examples/01-seed-master-tree.md');
  const f1 = state.nodes.find((x) => x.id === 'F1')!;

  it('the existing code becomes an artifact entry and moves its node to prototyped, never further', () => {
    expect(validate(state)).toEqual([]);
    expect(f1.stage).toBe('prototyped');
    const ev = state.entries.find((e) => e.id === f1.evidenceIds[0])!;
    expect(ev.data.kind).toBe('artifact');
    expect(state.nodes.every((x) => !['supported', 'verified'].includes(x.stage))).toBe(true);
  });

  it("the user's messages are quoted in a context report with file:line refs, cited and acked", () => {
    const e2 = state.entries.find((e) => e.id === 'E-2')!;
    expect(e2.data.kind === 'report' && e2.data.payload.kind === 'context').toBe(true);
    if (e2.data.kind !== 'report' || e2.data.payload.kind !== 'context') return;
    for (const r of e2.data.payload.refs.filter((x) => x.uri.endsWith('.jsonl') || x.uri.includes('.jsonl#'))) expect(r.label).toMatch(/\.jsonl:\d+$/);
    expect(e2.data.payload.refs.some((r) => r.uri.includes('.jsonl#L'))).toBe(true);
    const change = state.entries.filter((e) => e.data.kind === 'change' && e.data.entityId === 'F1').pop()!;
    expect(change.data.kind === 'change' && change.data.sourceIds).toContain('E-2');
    expect(selectPending(state)).toEqual([]);
  });

  it('the skills and the role file tell the tree manager to do this', () => {
    for (const f of ['.claude/skills/seed-master-tree/SKILL.md', '.claude/skills/reconcile-tree/SKILL.md', '.claude/agents/tree-manager.md']) {
      const t = read(f);
      expect(t, f).toContain('read my codebase at <path>');
      expect(t, f).toMatch(/intent/);
    }
    expect(read('.claude/skills/seed-master-tree/SKILL.md')).toMatch(/file:line/);
  });
});

describe('the page shows how far along each goal is', () => {
  // examples/01 after the codebase read: F1 prototyped under P1 under G1; everything else open or framed.
  const state = replayTreeManager('examples/01-seed-master-tree.md');

  it('selectProgress: own rung on the stage ladder plus descendant stage counts, never a percentage or rolled-up stage', () => {
    const p = selectProgress(state);
    const g1 = p.get('G1')!;
    expect(g1.rung).toBe(2); // framed: G1 is not promoted because F1 is prototyped
    expect(g1.belowTotal).toBe(state.nodes.length - 1);
    expect(g1.below.prototyped).toBe(1);
    expect(belowText(p.get('P1')!)).toBe('1 prototyped');
    expect(belowText(p.get('F1')!)).toBe('');
    expect(p.get('F1')!.rung).toBe(3);
    const retired = selectProgress({ ...state, nodes: state.nodes.map((x) => (x.id === 'P4' ? { ...x, stage: 'retired' as const } : x)) });
    expect(retired.get('P4')!.rung).toBeNull();
    expect(treeStageText(state)).toMatch(/^1 prototyped · \d+ framed/);
  });

  const html = (s: State, selectedNodeId: string | null = null) => renderToStaticMarkup(createElement(Tree, {
    state: s, selectedNodeId, selectNode: () => {}, selectBet: () => {},
    prompt: (i: Omit<PromptInput, 'workspacePath' | 'orgBin'>) => renderStartPrompt(s, { ...i, workspacePath: WS, orgBin: ORG }),
  }));

  it('each branch row shows its own stage step and what its descendants have reached; the tree has a one-line summary', () => {
    const page = html(state);
    expect(page).toContain('aria-label="stage framed, step 2 of 5"');
    expect(page).toContain('aria-label="stage prototyped, step 3 of 5"');
    expect(page).toMatch(/below: 1 prototyped · \d+ framed/); // G1's row
    expect(page).toContain('below: 1 prototyped<'); // P1's row
    expect(page).toContain(`${state.nodes.length} nodes: ${treeStageText(state)}`);
  });

  it('the selected node detail shows the ladder with its current stage marked', () => {
    const page = html(state, 'F1');
    expect(page).toMatch(/open<\/li><li[^>]*>framed<\/li><li[^>]*aria-current="step"[^>]*>prototyped<\/li><li[^>]*>supported<\/li><li[^>]*>verified/);
  });

  it('with a tree, the tree pane still copies a tree-manager prompt (resume pane 1, reconcile, read a codebase) without selecting a node', () => {
    const page = html(state);
    expect(page).toContain('Copy tree-manager prompt');
    expect(html(empty())).toContain('Copy tree-manager seed prompt');
  });
});

describe('narrate-tree tells how far each goal is, as the page does', () => {
  it('its Whole map asks for each goal its own stage and the stages below it, never a percentage', () => {
    const t = read('.claude/skills/narrate-tree/SKILL.md');
    const whole = /## Whole map\n([\s\S]*?)\n## /.exec(t)![1];
    expect(whole).toMatch(/own stage/);
    expect(whole).toMatch(/below/);
    expect(whole).toMatch(/percentage/);
  });
});
