// Pure selectors + prompt rendering (SPEC §9.1). Owned by the select/UI agent; the names and the
// signatures of selectPending and renderStartPrompt are fixed because the CLI depends on them.
// No I/O, clocks or randomness: every function derives its answer from the State it is given.
import type {
  ArtifactRef, Bet, Deliverable, Entry, EntryKind, EntryOf, ID, Observation, ProblemNode, Report, Review, Spec, Stage, State, TicketRef, TicketState,
} from './types';

export type PromptRole = 'tree-manager' | 'bet-manager' | 'execution' | 'reviewer';
export type PromptPurpose =
  | 'seed' | 'correction' | 'reconcile'            // tree-manager
  | 'new-bet' | 'explore' | 'refine-plan' | 'next-bet' // bet-manager
  | 'execute' | 'sync'                              // execution
  | 'review';                                       // reviewer
export type PromptInput = {
  role: PromptRole;
  purpose?: PromptPurpose;
  workspacePath: string;   // absolute path of the repo holding .organizer/
  nodeId?: string;
  betId?: string;
  deliverableId?: string;
};

// ---------------------------------------------------------------- small helpers

const isKind = <K extends EntryKind>(k: K) => (e: Entry): e is EntryOf<K> => e.data.kind === k;
const bySeq = (a: Entry, b: Entry) => a.seq - b.seq;
const entriesOf = <K extends EntryKind>(state: State, k: K): EntryOf<K>[] => state.entries.filter(isKind(k)).sort(bySeq);
const clip = (s: string, n = 160) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const reportsOf = <K extends Report['kind']>(state: State, k: K) =>
  entriesOf(state, 'report').filter((e) => e.data.payload.kind === k) as (EntryOf<'report'> & { data: { payload: Extract<Report, { kind: K }> } })[];

/** One-line human description of any entry, used for evidence snippets and timelines. */
export function entrySnippet(e: Entry): string {
  const d = e.data;
  switch (d.kind) {
    case 'report': {
      const p = d.payload;
      switch (p.kind) {
        case 'context': return `context: ${clip(p.text)}`;
        case 'bet_proposal': return `bet proposal ${p.bet.id}: ${clip(p.bet.title)}`;
        case 'plan_patch': return `plan patch on v${p.basePlanVersion}: ${clip(p.reason)}`;
        case 'ticket_state': return `ticket ${p.after.id}: ${p.before ? `${p.before.name} → ` : ''}${p.after.name} (${p.after.type})`;
        case 'work': return `work on ${p.ticketIds.join(', ') || 'no ticket'}: ${clip(p.accomplished)}`;
        case 'prototype_review': return `prototype review ${clip(p.label, 60)}: ${p.decision}`;
        case 'run_request': return `run request (${p.mode}) with ${p.participant}`;
        case 'results': return `results for run ${p.runId}: ${p.observations.length} observation(s)`;
        case 'review': return `review recommendation: ${p.recommendation.verdict} — ${clip(p.recommendation.summary)}`;
      }
      return 'report';
    }
    case 'artifact': return `artifact ${clip(d.label, 80)}${d.refs[0] ? ` (${d.refs[0].uri})` : ''}`;
    case 'artifact_review': return `artifact review of ${d.artifactId}: ${d.decision} — ${clip(d.observations)}`;
    case 'run': return `run (${d.mode}) with ${d.participant} on plan v${d.snapshot.planVersion}${d.retrospective ? ' (retrospective)' : ''}`;
    case 'observation': return `${d.value.kind} [${d.provenance}]: ${clip(observationText(d.value))}`;
    case 'change': return `${d.entity} ${d.entityId} changed: ${clip(d.reason)}`;
    case 'ack': return `ack ${d.reportId} (${d.disposition}): ${clip(d.summary)}`;
  }
}

export function observationText(o: Observation): string {
  switch (o.kind) {
    case 'outcome': return `${o.text}${o.taskSuccess === null ? '' : o.taskSuccess ? ' (task succeeded)' : ' (task failed)'}`;
    case 'output_check': return `${o.text}${o.passed === null ? '' : o.passed ? ' (passed)' : ' (failed)'}`;
    case 'metric': return `${o.metricId} = ${o.value ?? 'not measured'}${o.baselineValue !== null ? ` (baseline ${o.baselineValue})` : ''}${o.note ? ` — ${o.note}` : ''}`;
    case 'bug': return `${o.text}${o.consequence ? ` — ${o.consequence}` : ''}`;
    case 'wow': return `${o.text}${o.observedBehavior ? ` — ${o.observedBehavior}` : ''}`;
    case 'question': return `${o.questionId}: ${o.answer ?? 'not asked / no answer'}`;
    case 'cta': return `${o.response}: ${o.text}`;
    case 'other': return o.text;
  }
}

export function specSummary(s: Spec): string {
  switch (s.kind) {
    case 'person': return `${s.audience}${s.candidate ? ` — candidate: ${s.candidate}` : ' — no candidate yet'}${s.sessionTime ? ` — session ${s.sessionTime}` : ''}; outreach: ${s.outreach}`;
    case 'communication': return `Understand: ${s.understand} Feel: ${s.feel} Story: ${s.story} Format: ${s.format}`;
    case 'flow': return `${s.steps.join(' → ')}${s.solutions.length ? `; solutions: ${s.solutions.map((x) => `${x.nodeId}: ${x.approach}`).join('; ')}` : ''}`;
    case 'cta': return `Ask: ${s.ask} Observe: ${s.behaviorToObserve}`;
    case 'artifact': return `${s.desiredOutput}; approach: ${s.approach}; format: ${s.format}`;
  }
}

export const betClaim = (b: Bet): string => (b.kind === 'outcome' ? b.outcome : b.outputGoal);

/** Bet → deliverables, in state order. */
const deliverablesOf = (state: State, betId: ID) => state.deliverables.filter((d) => d.betId === betId);

/** Report entries that belong to a bet: scoped to it, sent by a session bound to it, or scoped to one of its deliverables. */
function reportBelongsToBet(state: State, e: EntryOf<'report'>, betId: ID): boolean {
  if (e.scope.betId === betId || e.data.from.betId === betId) return true;
  const dId = e.scope.deliverableId ?? e.data.from.deliverableId;
  if (dId && state.deliverables.some((d) => d.id === dId && d.betId === betId)) return true;
  const p = e.data.payload;
  if (p.kind === 'bet_proposal' && p.bet.id === betId) return true;
  return false;
}

// ---------------------------------------------------------------- pending / follow-ups

/** Reports with no ack entry, oldest first. */
export function selectPending(state: State): EntryOf<'report'>[] {
  const acked = new Set(entriesOf(state, 'ack').map((a) => a.data.reportId));
  return entriesOf(state, 'report').filter((r) => !acked.has(r.id));
}

export type Followup = { report: EntryOf<'report'>; ack: EntryOf<'ack'> };
/** Reports whose latest ack is `needs_followup`: preserved but incomplete, surfaced until a later ack resolves them. */
export function selectFollowups(state: State): Followup[] {
  const latestAck = new Map<ID, EntryOf<'ack'>>();
  for (const a of entriesOf(state, 'ack')) latestAck.set(a.data.reportId, a);
  const out: Followup[] = [];
  for (const r of entriesOf(state, 'report')) {
    const ack = latestAck.get(r.id);
    if (ack && ack.data.disposition === 'needs_followup') out.push({ report: r, ack });
  }
  return out;
}

// ---------------------------------------------------------------- tree

export type BetLink = { betId: ID; title: string; kind: Bet['kind']; phase: Bet['phase']; relation: 'target' | 'scope' | 'ancestor-target' | 'ancestor-scope' };
export type TreeRow = {
  node: ProblemNode;
  depth: number;
  childIds: ID[];
  /** Bets whose target or scope contains this node. */
  directBets: BetLink[];
  /** Bets whose target or scope contains an ancestor of this node (not already direct). */
  ancestorBets: BetLink[];
  stage: Stage;
  evidence: { id: ID; snippet: string; missing: boolean }[];
  dependencies: { id: ID; title: string | null }[];
  /** Nodes that list this node as a prerequisite. */
  dependents: { id: ID; title: string }[];
};

/** All nodes in hierarchy order (depth-first, siblings in state order). Retired/invalidated branches are kept. Orphans (parent missing) are treated as roots. */
export function selectTree(state: State): TreeRow[] {
  const byId = new Map(state.nodes.map((n) => [n.id, n]));
  const entryById = new Map(state.entries.map((e) => [e.id, e]));
  const children = new Map<ID | null, ProblemNode[]>();
  for (const n of state.nodes) {
    const key = n.parentId && byId.has(n.parentId) ? n.parentId : null;
    const list = children.get(key) ?? [];
    list.push(n);
    children.set(key, list);
  }
  const linksFor = (n: ProblemNode, ancestor: boolean): BetLink[] =>
    state.bets.flatMap((b) => {
      const rel = b.targetNodeId === n.id ? 'target' : b.scopeNodeIds.includes(n.id) ? 'scope' : null;
      if (!rel) return [];
      return [{ betId: b.id, title: b.title, kind: b.kind, phase: b.phase, relation: (ancestor ? `ancestor-${rel}` : rel) as BetLink['relation'] }];
    });

  const rows: TreeRow[] = [];
  const seen = new Set<ID>();
  const walk = (n: ProblemNode, depth: number, ancestors: ProblemNode[]) => {
    if (seen.has(n.id)) return; // defensive against an invalid parent cycle
    seen.add(n.id);
    const direct = linksFor(n, false);
    const directIds = new Set(direct.map((l) => l.betId));
    const anc: BetLink[] = [];
    for (const a of ancestors) for (const l of linksFor(a, true)) if (!directIds.has(l.betId) && !anc.some((x) => x.betId === l.betId)) anc.push(l);
    const kids = children.get(n.id) ?? [];
    rows.push({
      node: n,
      depth,
      childIds: kids.map((k) => k.id),
      directBets: direct,
      ancestorBets: anc,
      stage: n.stage,
      evidence: n.evidenceIds.map((id) => {
        const e = entryById.get(id);
        return { id, snippet: e ? entrySnippet(e) : 'missing entry', missing: !e };
      }),
      dependencies: n.dependsOnIds.map((id) => ({ id, title: byId.get(id)?.title ?? null })),
      dependents: state.nodes.filter((m) => m.dependsOnIds.includes(n.id)).map((m) => ({ id: m.id, title: m.title })),
    });
    for (const k of kids) walk(k, depth + 1, [n, ...ancestors]);
  };
  for (const r of children.get(null) ?? []) walk(r, 0, []);
  // Nodes caught in a parent cycle never reach a root; keep them visible at depth 0.
  for (const n of state.nodes) if (!seen.has(n.id)) walk(n, 0, []);
  return rows;
}

/** The root node id of a node (follows parentId; stops on cycles or missing parents). */
export function rootOf(state: State, nodeId: ID): ID | null {
  const byId = new Map(state.nodes.map((n) => [n.id, n]));
  let cur = byId.get(nodeId);
  if (!cur) return null;
  const seen = new Set<ID>();
  while (cur.parentId && byId.has(cur.parentId) && !seen.has(cur.id)) {
    seen.add(cur.id);
    cur = byId.get(cur.parentId)!;
  }
  return cur.id;
}

// ---------------------------------------------------------------- tickets

export type TicketView = TicketRef & {
  /** Newest observed ticket_state report for this ticket (acked or not). */
  latest: TicketState | null;
  latestReportId: ID | null;
  latestSeq: number | null;
  /** The newest ticket_state report has not been acked by the tree manager yet. */
  reportPending: boolean;
  /** A started/completed transition with no later `work` report naming the ticket. */
  workReportMissing: boolean;
};

function ticketViews(state: State, tickets: TicketRef[]): TicketView[] {
  const acked = new Set(entriesOf(state, 'ack').map((a) => a.data.reportId));
  const ts = reportsOf(state, 'ticket_state');
  const work = reportsOf(state, 'work');
  return tickets.map((t) => {
    const mine = ts.filter((e) => e.data.payload.after.id === t.id);
    const last = mine[mine.length - 1];
    const lastActive = [...mine].reverse().find((e) => e.data.payload.after.type === 'completed' || e.data.payload.after.type === 'started');
    const workReportMissing = !!lastActive && !work.some((w) => w.seq > lastActive.seq && w.data.payload.ticketIds.includes(t.id));
    return {
      ...t,
      latest: last ? last.data.payload.after : null,
      latestReportId: last ? last.id : null,
      latestSeq: last ? last.seq : null,
      reportPending: !!last && !acked.has(last.id),
      workReportMissing,
    };
  });
}

// ---------------------------------------------------------------- bets

export type BetFilter = 'active' | 'closed' | 'all';
export type BetSummary = {
  id: ID;
  title: string;
  kind: Bet['kind'];
  phase: Bet['phase'];
  claim: string;
  targetNodeId: ID;
  targetTitle: string | null;
  scope: { id: ID; title: string | null }[];
  dueAt: string | null;
  readiness: { total: number; exploring: number; specified: number; ready: number };
  pendingCount: number;
  blockers: string[];
  supportsDeliverableId: ID | null;
  parentBetId: ID | null;
  verdict: Review['verdict'] | null;
};

function betBlockers(state: State, bet: Bet): string[] {
  const out: string[] = [];
  for (const f of selectFollowups(state)) {
    if (reportBelongsToBet(state, f.report, bet.id)) out.push(`needs follow-up: report ${f.report.id} — ${clip(f.ack.data.summary, 120)}`);
  }
  for (const d of deliverablesOf(state, bet.id)) {
    for (const t of ticketViews(state, d.tickets)) if (t.workReportMissing) out.push(`work report missing: ${t.id} (${d.id})`);
  }
  // Blockers named in the newest work report per deliverable, until a later work report drops them.
  const work = reportsOf(state, 'work').filter((w) => reportBelongsToBet(state, w, bet.id));
  const latestByDeliverable = new Map<string, (typeof work)[number]>();
  for (const w of work) latestByDeliverable.set(w.scope.deliverableId ?? w.data.from.deliverableId ?? '', w);
  for (const w of latestByDeliverable.values()) for (const b of w.data.payload.blockers) out.push(`reported blocker (${w.id}): ${clip(b, 120)}`);
  return out;
}

const parentBetOf = (state: State, bet: Bet): ID | null => {
  if (bet.kind !== 'output' || !bet.supportsDeliverableId) return null;
  return state.deliverables.find((d) => d.id === bet.supportsDeliverableId)?.betId ?? null;
};

export function selectBets(state: State, filter: BetFilter = 'all'): BetSummary[] {
  const nodeTitle = (id: ID) => state.nodes.find((n) => n.id === id)?.title ?? null;
  const pending = selectPending(state);
  return state.bets
    .filter((b) => filter === 'all' || (filter === 'closed' ? b.phase === 'closed' : b.phase !== 'closed'))
    .map((b) => {
      const ds = deliverablesOf(state, b.id);
      return {
        id: b.id,
        title: b.title,
        kind: b.kind,
        phase: b.phase,
        claim: betClaim(b),
        targetNodeId: b.targetNodeId,
        targetTitle: nodeTitle(b.targetNodeId),
        scope: b.scopeNodeIds.map((id) => ({ id, title: nodeTitle(id) })),
        dueAt: b.dueAt,
        readiness: {
          total: ds.length,
          exploring: ds.filter((d) => d.status === 'exploring').length,
          specified: ds.filter((d) => d.status === 'specified').length,
          ready: ds.filter((d) => d.status === 'ready').length,
        },
        pendingCount: pending.filter((r) => reportBelongsToBet(state, r, b.id)).length,
        blockers: betBlockers(state, b),
        supportsDeliverableId: b.kind === 'output' ? b.supportsDeliverableId : null,
        parentBetId: parentBetOf(state, b),
        verdict: b.review?.verdict ?? null,
      };
    });
}

export type ArtifactView = {
  entry: EntryOf<'artifact'>;
  label: string;
  approach: string;
  refs: ArtifactRef[];
  supersedesId: ID | null;
  supersededById: ID | null;
  /** Deliverables of this bet that selected (adopted) this artifact. */
  selectedBy: ID[];
  reviews: EntryOf<'artifact_review'>[];
};
export type ObservationView = { entry: EntryOf<'observation'>; value: Observation; supersededById: ID | null; supersedesId: ID | null };
export type RunView = {
  entry: EntryOf<'run'>;
  observations: ObservationView[];
  /** Observations grouped by observation kind, superseded ones kept (marked) — never deleted. */
  byKind: Partial<Record<Observation['kind'], ObservationView[]>>;
};
export type DeliverableView = {
  deliverable: Deliverable;
  summary: string;
  tickets: TicketView[];
  readyEvidence: { id: ID; snippet: string; missing: boolean }[];
  selectedArtifacts: { id: ID; label: string | null }[];
  /** Output bets supporting this deliverable. */
  supportBets: { id: ID; title: string; phase: Bet['phase'] }[];
};
export type BetView = {
  bet: Bet;
  claim: string;
  target: { id: ID; title: string | null };
  scope: { id: ID; title: string | null }[];
  deliverables: DeliverableView[];
  artifacts: ArtifactView[];
  runs: RunView[];
  /** Output bets supporting one of this bet's deliverables. */
  supportBets: { id: ID; title: string; phase: Bet['phase']; deliverableId: ID }[];
  /** For an output bet: the bet owning the deliverable it supports. */
  parentBet: { id: ID; title: string; deliverableId: ID } | null;
  review: Review | null;
  reviewEvidence: { id: ID; snippet: string; missing: boolean }[];
  /** The newest submitted review recommendation (may still be pending reconciliation). */
  proposedReview: EntryOf<'report'> | null;
  pending: EntryOf<'report'>[];
  followups: Followup[];
  blockers: string[];
};

export function selectBetView(state: State, betId: ID): BetView | null {
  const bet = state.bets.find((b) => b.id === betId);
  if (!bet) return null;
  const entryById = new Map(state.entries.map((e) => [e.id, e]));
  const nodeTitle = (id: ID) => state.nodes.find((n) => n.id === id)?.title ?? null;
  const resolve = (id: ID) => {
    const e = entryById.get(id);
    return { id, snippet: e ? entrySnippet(e) : 'missing entry', missing: !e };
  };
  const ds = deliverablesOf(state, betId);
  const dIds = new Set(ds.map((d) => d.id));

  const supportBets = state.bets.flatMap((b) =>
    b.kind === 'output' && b.supportsDeliverableId && dIds.has(b.supportsDeliverableId) ? [{ id: b.id, title: b.title, phase: b.phase, deliverableId: b.supportsDeliverableId }] : []);
  const parentId = parentBetOf(state, bet);
  const parentBetEntity = parentId ? state.bets.find((b) => b.id === parentId) : undefined;
  const parentBet = parentBetEntity && bet.kind === 'output' && bet.supportsDeliverableId
    ? { id: parentBetEntity.id, title: parentBetEntity.title, deliverableId: bet.supportsDeliverableId } : null;

  // Artifacts: scoped to this bet or its deliverables, or adopted by one of its deliverables; plus the supersession chain.
  const selectedIds = new Set(ds.flatMap((d) => d.selectedArtifactIds));
  const allArtifacts = entriesOf(state, 'artifact');
  const mineIds = new Set(allArtifacts.filter((a) => a.scope.betId === betId || (a.scope.deliverableId && dIds.has(a.scope.deliverableId)) || selectedIds.has(a.id)).map((a) => a.id));
  let grew = true;
  while (grew) {
    grew = false;
    for (const a of allArtifacts) {
      const linked = (a.data.supersedesId && mineIds.has(a.data.supersedesId)) || allArtifacts.some((b) => mineIds.has(b.id) && b.data.supersedesId === a.id);
      if (linked && !mineIds.has(a.id)) { mineIds.add(a.id); grew = true; }
    }
  }
  const reviews = entriesOf(state, 'artifact_review');
  const artifacts: ArtifactView[] = allArtifacts.filter((a) => mineIds.has(a.id)).map((a) => ({
    entry: a,
    label: a.data.label,
    approach: a.data.approach,
    refs: a.data.refs,
    supersedesId: a.data.supersedesId ?? null,
    supersededById: allArtifacts.find((b) => b.data.supersedesId === a.id)?.id ?? null,
    selectedBy: ds.filter((d) => d.selectedArtifactIds.includes(a.id)).map((d) => d.id),
    reviews: reviews.filter((r) => r.data.artifactId === a.id),
  }));

  const allObs = entriesOf(state, 'observation');
  const runs: RunView[] = entriesOf(state, 'run').filter((r) => r.data.snapshot.betId === betId).map((r) => {
    const observations = allObs.filter((o) => o.data.runId === r.id).map((o) => ({
      entry: o,
      value: o.data.value,
      supersedesId: o.data.supersedesId ?? null,
      supersededById: allObs.find((x) => x.data.supersedesId === o.id)?.id ?? null,
    }));
    const byKind: RunView['byKind'] = {};
    for (const o of observations) (byKind[o.value.kind] ??= []).push(o);
    return { entry: r, observations, byKind };
  });

  const deliverables: DeliverableView[] = ds.map((d) => ({
    deliverable: d,
    summary: specSummary(d.spec),
    tickets: ticketViews(state, d.tickets),
    readyEvidence: d.readyEvidenceIds.map(resolve),
    selectedArtifacts: d.selectedArtifactIds.map((id) => {
      const e = entryById.get(id);
      return { id, label: e && e.data.kind === 'artifact' ? e.data.label : null };
    }),
    supportBets: supportBets.filter((s) => s.deliverableId === d.id).map(({ id, title, phase }) => ({ id, title, phase })),
  }));

  const reviewReports = reportsOf(state, 'review').filter((r) => reportBelongsToBet(state, r, betId));
  return {
    bet,
    claim: betClaim(bet),
    target: { id: bet.targetNodeId, title: nodeTitle(bet.targetNodeId) },
    scope: bet.scopeNodeIds.map((id) => ({ id, title: nodeTitle(id) })),
    deliverables,
    artifacts,
    runs,
    supportBets,
    parentBet,
    review: bet.review,
    reviewEvidence: (bet.review?.evidenceIds ?? []).map(resolve),
    proposedReview: reviewReports[reviewReports.length - 1] ?? null,
    pending: selectPending(state).filter((r) => reportBelongsToBet(state, r, betId)),
    followups: selectFollowups(state).filter((f) => reportBelongsToBet(state, f.report, betId)),
    blockers: betBlockers(state, bet),
  };
}

// ---------------------------------------------------------------- diff

export const MATERIAL_FIELDS = {
  node: ['title', 'problem', 'candidateSolution', 'context', 'stage', 'dependsOnIds', 'criterion', 'parentId'],
  bet: ['hypothesis', 'protocol', 'phase', 'review'],
  deliverable: ['spec', 'status'],
} as const;

export type FieldChange = { field: string; before: unknown; after: unknown };
export type DiffChange = { entryId: ID; seq: number; at: string; created: boolean; fields: FieldChange[]; reason: string; sourceIds: ID[] };
export type DiffGroup = { entity: 'node' | 'bet' | 'deliverable'; entityId: ID; title: string | null; changes: DiffChange[] };
export type TreeDiff = {
  rootId: ID;
  fromSeq: number;
  toSeq: number | null;
  groups: DiffGroup[];
  /** Runs and observations recorded in the window for bets under this root. */
  results: (EntryOf<'run'> | EntryOf<'observation'>)[];
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const field = (v: unknown, k: string): unknown => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined);

/**
 * Material changes under a root with fromSeq < seq <= toSeq (toSeq omitted = up to the newest entry).
 * Change entries that touch no material field (bookkeeping such as nextAction, tickets, planVersion) are dropped.
 */
export function selectDiff(state: State, rootId: ID, fromSeq: number, toSeq?: number): TreeDiff {
  const inWindow = (e: Entry) => e.seq > fromSeq && (toSeq === undefined || e.seq <= toSeq);
  const betRoot = new Map(state.bets.map((b) => [b.id, b.rootId]));
  const delivBet = new Map(state.deliverables.map((d) => [d.id, d.betId]));
  const underRoot = (c: EntryOf<'change'>): boolean => {
    const d = c.data;
    if (d.entity === 'node') {
      const r = rootOf(state, d.entityId);
      if (r) return r === rootId;
      const parent = (field(d.after, 'parentId') ?? field(d.before, 'parentId')) as ID | null | undefined;
      return parent ? rootOf(state, parent) === rootId : d.entityId === rootId;
    }
    if (d.entity === 'bet') return (betRoot.get(d.entityId) ?? field(d.after, 'rootId') ?? field(d.before, 'rootId')) === rootId;
    const bId = (delivBet.get(d.entityId) ?? field(d.after, 'betId') ?? field(d.before, 'betId')) as ID | undefined;
    return !!bId && betRoot.get(bId) === rootId;
  };
  const title = (entity: DiffGroup['entity'], id: ID): string | null => {
    if (entity === 'node') return state.nodes.find((n) => n.id === id)?.title ?? null;
    if (entity === 'bet') return state.bets.find((b) => b.id === id)?.title ?? null;
    const d = state.deliverables.find((x) => x.id === id);
    return d ? `${d.spec.kind} (${d.betId})` : null;
  };

  const groups = new Map<string, DiffGroup>();
  for (const c of entriesOf(state, 'change').filter(inWindow)) {
    if (!underRoot(c)) continue;
    const { entity, entityId, before, after, reason, sourceIds } = c.data;
    const created = before === null || before === undefined;
    const fields: FieldChange[] = [];
    for (const f of MATERIAL_FIELDS[entity]) {
      const b = created ? undefined : field(before, f);
      const a = field(after, f);
      if (created ? a !== undefined && a !== null && !(Array.isArray(a) && a.length === 0) && a !== '' : !same(b, a)) fields.push({ field: f, before: b ?? null, after: a ?? null });
    }
    if (!fields.length && !created) continue;
    const key = `${entity}:${entityId}`;
    const g = groups.get(key) ?? { entity, entityId, title: title(entity, entityId), changes: [] };
    g.changes.push({ entryId: c.id, seq: c.seq, at: c.at, created, fields, reason, sourceIds });
    groups.set(key, g);
  }
  const rootBets = new Set(state.bets.filter((b) => b.rootId === rootId).map((b) => b.id));
  const runById = new Map(entriesOf(state, 'run').map((r) => [r.id, r]));
  const results = state.entries.filter(inWindow).sort(bySeq).filter((e): e is EntryOf<'run'> | EntryOf<'observation'> => {
    if (e.data.kind === 'run') return rootBets.has(e.data.snapshot.betId);
    if (e.data.kind === 'observation') {
      const run = runById.get(e.data.runId);
      return !!run && rootBets.has(run.data.snapshot.betId);
    }
    return false;
  });
  return { rootId, fromSeq, toSeq: toSeq ?? null, groups: [...groups.values()], results };
}

// ---------------------------------------------------------------- prompts

export const ROLE_SKILLS: Record<PromptRole, string[]> = {
  'tree-manager': ['seed-master-tree', 'write-problem-node', 'reconcile-tree', 'verify-node', 'narrate-tree'],
  'bet-manager': ['shape-bet', 'explore-bet', 'specify-deliverables'],
  reviewer: ['fill-results', 'review-bet'],
  execution: [],
};

const DEFAULT_PURPOSE: Record<PromptRole, PromptPurpose> = {
  'tree-manager': 'reconcile',
  'bet-manager': 'explore',
  execution: 'execute',
  reviewer: 'review',
};

/** The newest bet review that carries a next-bet context: the given bet's, else the most recently reviewed bet under any root. */
function latestHandoff(state: State, betId?: ID): { bet: Bet; context: string } | null {
  if (betId) {
    const b = state.bets.find((x) => x.id === betId);
    return b?.review?.nextBetContext ? { bet: b, context: b.review.nextBetContext } : null;
  }
  let best: { bet: Bet; seq: number } | null = null;
  for (const b of state.bets) {
    if (!b.review?.nextBetContext) continue;
    const lastChange = entriesOf(state, 'change').filter((c) => c.data.entity === 'bet' && c.data.entityId === b.id).pop();
    const seq = lastChange?.seq ?? b.startSeq;
    if (!best || seq >= best.seq) best = { bet: b, seq };
  }
  return best ? { bet: best.bet, context: best.bet.review!.nextBetContext } : null;
}

/** A copy-ready role prompt: absolute workspace path, stable IDs, skill names, the /org-attach line, latest handoff. */
export function renderStartPrompt(state: State, input: PromptInput): string {
  const { role, workspacePath: ws } = input;
  const purpose = input.purpose ?? (role === 'tree-manager' && state.nodes.length === 0 ? 'seed' : role === 'bet-manager' && !input.betId ? 'new-bet' : DEFAULT_PURPOSE[role]);
  const bet = input.betId ? state.bets.find((b) => b.id === input.betId) : undefined;
  const deliverable = input.deliverableId ? state.deliverables.find((d) => d.id === input.deliverableId) : undefined;
  const betId = input.betId ?? deliverable?.betId;
  const node = input.nodeId ? state.nodes.find((n) => n.id === input.nodeId) : undefined;
  const newBet = role === 'bet-manager' && (purpose === 'new-bet' || purpose === 'next-bet') && !input.betId;

  const attachBet = role === 'tree-manager' ? undefined : newBet ? '<new-bet-id>' : betId;
  const attachArgs = [role, attachBet, role === 'execution' ? input.deliverableId : undefined].filter(Boolean).join(' ');
  const L: string[] = [];
  L.push(`You are the organizer ${role} (${purpose}). Workspace: ${ws}`);
  if (newBet) L.push(`First agree a new stable bet ID with the user (e.g. a UUID), then bind this session to it.`);
  L.push(`First run: /org-attach ${attachArgs}`);
  L.push(`Read state: cd ${ws} && bin/org read (or read ${ws}/.organizer/workspace.json, field "state"). Never edit that file.`);
  L.push(role === 'tree-manager'
    ? `Write: bin/org apply <batch.json> (expectedRevision required; ack each report you reconcile). Pending reports: bin/org pending.`
    : `Report: write the report JSON, then cd ${ws} && bin/org submit <report.json>. Only the tree manager changes canonical state.`);
  const skills = ROLE_SKILLS[role];
  L.push(skills.length ? `Load skills: ${skills.join(', ')}.` : `No organizer skills: use your normal coding tools and conventions.`);

  const ids: string[] = [];
  if (node) ids.push(`node ${node.id} "${node.title}" (${node.kind}, ${node.stage})`);
  else if (input.nodeId) ids.push(`node ${input.nodeId}`);
  if (betId) {
    const b = state.bets.find((x) => x.id === betId);
    ids.push(b ? `bet ${b.id} "${b.title}" (${b.kind}, ${b.phase}, plan v${b.planVersion}, root ${b.rootId}, target ${b.targetNodeId})` : `bet ${betId}`);
  }
  if (deliverable) ids.push(`deliverable ${deliverable.id} (${deliverable.spec.kind}, ${deliverable.status})`);
  else if (input.deliverableId) ids.push(`deliverable ${input.deliverableId}`);
  if (ids.length) L.push(`IDs: ${ids.join('; ')}.`);

  switch (purpose) {
    case 'seed':
      L.push(`Task: the user will paste a long rant. Propose the whole master tree and its story with seed-master-tree and write-problem-node, read it back, and apply only the accepted version. Keep unknowns unknown.`);
      break;
    case 'correction':
      L.push(`Task: the user will correct ${node ? `node ${node.id}` : 'the tree'}. Apply it with reconcile-tree and write-problem-node; preserve unrelated branches, history and evidence; confirm root-meaning or reparent changes first.`);
      break;
    case 'reconcile':
      L.push(`Task: read all pending reports (bin/org pending), reconcile them into nodes, bets and deliverables with reconcile-tree / verify-node, and ack each in the same batch.${betId ? ` Start with reports for bet ${betId}.` : ''}`);
      break;
    case 'new-bet':
      L.push(`Task: shape a new bet${node ? ` targeting node ${node.id}` : ''} with shape-bet: the user will describe the opportunity, desired outcome, time and people. Submit a bet_proposal report; the tree manager commits it.`);
      break;
    case 'next-bet': {
      const h = latestHandoff(state, input.betId);
      L.push(`Task: shape the next bet from the previous review with shape-bet, then submit a bet_proposal report.`);
      L.push(h ? `Handoff from bet ${h.bet.id}:\n${h.context}` : `No stored next-bet handoff yet; ask the user for context.`);
      break;
    }
    case 'explore':
      L.push(`Task: explore bet ${betId ?? '?'} with explore-bet: work backward from the person, prototype or read prototypes, and submit each meaningful discovery (prototype_review / plan_patch / context).`);
      break;
    case 'refine-plan':
      L.push(`Task: refine bet ${betId ?? '?'}'s plan with specify-deliverables: specify ready rows, create real Linear tickets with the Linear MCP (DREAM), and submit a plan_patch on plan v${bet?.planVersion ?? '?'}.`);
      break;
    case 'execute':
    case 'sync': {
      if (deliverable) {
        L.push(`Deliverable spec: ${specSummary(deliverable.spec)}`);
        if (deliverable.acceptance.length) L.push(`Acceptance:\n${deliverable.acceptance.map((a) => `- ${a}`).join('\n')}`);
        L.push(deliverable.tickets.length ? `Linear tickets:\n${deliverable.tickets.map((t) => `- ${t.id} ${t.title} ${t.url}`).join('\n')}` : `No linked Linear tickets yet.`);
      }
      L.push(purpose === 'sync'
        ? `Task: run /org-sync to record the current state of the linked tickets, then submit a short factual work report of what changed.`
        : `Task: the user will paste the relevant Linear links. Do the work; when a ticket's status changes, submit a short factual work report (what changed, artifacts, checks, discoveries, blockers, next).`);
      break;
    }
    case 'review': {
      const runs = entriesOf(state, 'run').filter((r) => r.data.snapshot.betId === betId).map((r) => r.id);
      if (runs.length) L.push(`Frozen runs: ${runs.join(', ')}.`);
      L.push(`Task: the user will paste notes. Fill results with fill-results (submit a results report against a frozen run), then recommend a verdict with review-bet (review report with real evidence IDs and nextBetContext).`);
      break;
    }
  }
  return L.join('\n');
}
