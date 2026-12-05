// How far along each node is (flow 1: "how far away we are"), for the page's Tree. Pure, derived from State.
// SPEC §3.1: the stage is the only maturity field, there is no percentage completion, and a parent is never promoted
// because its children are green. So this shows a node's own rung on the stage ladder and counts its descendants'
// stages; it never computes a percentage or a rolled-up stage.
import type { ID, Stage, State } from './types';

/** The forward ladder; invalidated and retired are off it. */
export const STAGE_LADDER = ['open', 'framed', 'prototyped', 'supported', 'verified'] as const satisfies readonly Stage[];
/** Display order for descendant counts: furthest first, off-ladder stages last. */
const COUNT_ORDER: Stage[] = ['verified', 'supported', 'prototyped', 'framed', 'open', 'invalidated', 'retired'];

export type NodeProgress = {
  /** 1-based rung of the node's own stage on STAGE_LADDER, null when invalidated or retired. */
  rung: number | null;
  /** Stage counts over every descendant (not the node itself). */
  below: Partial<Record<Stage, number>>;
  belowTotal: number;
};

export function selectProgress(state: State): Map<ID, NodeProgress> {
  const byId = new Map(state.nodes.map((n) => [n.id, n]));
  const kids = new Map<ID, ID[]>();
  for (const n of state.nodes) if (n.parentId && byId.has(n.parentId)) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n.id]);
  const out = new Map<ID, NodeProgress>();
  for (const n of state.nodes) {
    const below: Partial<Record<Stage, number>> = {};
    let total = 0;
    const seen = new Set<ID>([n.id]);
    const stack = [...(kids.get(n.id) ?? [])];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue; // defensive against a parent cycle
      seen.add(id);
      const d = byId.get(id)!;
      below[d.stage] = (below[d.stage] ?? 0) + 1;
      total++;
      stack.push(...(kids.get(id) ?? []));
    }
    const i = (STAGE_LADDER as readonly Stage[]).indexOf(n.stage);
    out.set(n.id, { rung: i < 0 ? null : i + 1, below, belowTotal: total });
  }
  return out;
}

/** "2 prototyped · 3 framed · 1 open": descendant counts, furthest stage first; '' for a leaf. */
export function belowText(p: NodeProgress): string {
  return COUNT_ORDER.filter((s) => p.below[s]).map((s) => `${p.below[s]} ${s}`).join(' · ');
}

/** Stage counts over the whole tree, in the same order (for the tree's one-line summary). */
export function treeStageText(state: State): string {
  const c: Partial<Record<Stage, number>> = {};
  for (const n of state.nodes) c[n.stage] = (c[n.stage] ?? 0) + 1;
  return COUNT_ORDER.filter((s) => c[s]).map((s) => `${c[s]} ${s}`).join(' · ');
}
