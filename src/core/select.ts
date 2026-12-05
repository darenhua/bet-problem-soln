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
  workspacePath: string;   // absolute path of the directory holding .organizer/
  /** Absolute path of the organizer's bin/org (the CLI and GET /state report it); `bin/org` when unknown. */
  orgBin?: string;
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
  // A one-liner bet starts with empty spec fields: show only what is written, never bare labels.
  const f = (label: string, v: string | null | undefined) => (v && v.trim() ? `${label}${v}` : '');
  const join = (...xs: string[]) => xs.filter(Boolean).join('; ');
  let out: string;
  switch (s.kind) {
    case 'person': out = join(f('', s.audience), f('candidate: ', s.candidate), f('session ', s.sessionTime), f('outreach: ', s.outreach)); break;
    case 'communication': out = join(f('Understand: ', s.understand), f('Feel: ', s.feel), f('Story: ', s.story), f('Format: ', s.format)); break;
    case 'flow': out = join(s.steps.filter((x) => x.trim()).join(' → '), s.solutions.length ? `solutions: ${s.solutions.map((x) => `${x.nodeId}: ${x.approach}`).join('; ')}` : ''); break;
    case 'cta': out = join(f('Ask: ', s.ask), f('Observe: ', s.behaviorToObserve)); break;
    case 'artifact': out = join(f('', s.desiredOutput), f('approach: ', s.approach), f('format: ', s.format)); break;
  }
  return out || 'not specified yet';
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
  /** The newest transition the mod asks a work report for (see workReportDue) has no later work report answering it. */
  workReportMissing: boolean;
};

const CLOSED_TYPES: readonly TicketState['type'][] = ['completed', 'canceled', 'duplicate'];
const OPEN_TYPES: readonly TicketState['type'][] = ['triage', 'backlog', 'unstarted', 'started'];

/**
 * Pure copy of the mod's rule (src/shell/linear.ts `classifyChange` + `isMeaningful`; core may not import the shell):
 * a transition is meaningful when it reaches completed/canceled/duplicate from another type, reopens (closed → open),
 * starts, or moves between two different known types. Same state, an unknown after-state, and a first observation
 * that lands in triage/backlog/unstarted are not. Keep the two in step.
 */
export function isMeaningfulTransition(before: TicketState | null, after: TicketState): boolean {
  if (after.type === 'unknown') return false;
  if (before !== null && before.stateId === after.stateId) return false;
  if (before === null) return after.type === 'started' || CLOSED_TYPES.includes(after.type);
  if (before.type === after.type) return false;
  if (CLOSED_TYPES.includes(after.type) || after.type === 'started') return true;
  if (CLOSED_TYPES.includes(before.type) && OPEN_TYPES.includes(after.type)) return true; // reopened
  return before.type !== 'unknown';
}

/**
 * Whether the messenger mod asks for a work report after this ticket_state report (SPEC §5.2 step 4): the report came
 * from a session bound as `execution` (recorded in the entry's `data.from.role`; the top-level `actor` is only the
 * session id) and the transition is meaningful. The mod also requires the change to have been made by that session's
 * own save rather than seen by /org-sync; that is not recorded in the entry, so a sync-observed transition counts too.
 */
const workReportDue = (e: EntryOf<'report'>): boolean => {
  const p = e.data.payload;
  return e.data.from.role === 'execution' && p.kind === 'ticket_state' && isMeaningfulTransition(p.before, p.after);
};

/**
 * A later work report answers a transition when it names the ticket (the mod's request pre-fills `ticketIds` with it),
 * or names no ticket and is for the same deliverable (the /org-report fallback shape; the same session when either
 * report has no deliverable). A work report that names only other tickets, or another deliverable, is about something else.
 */
function answers(w: EntryOf<'report'> & { data: { payload: Extract<Report, { kind: 'work' }> } }, t: EntryOf<'report'>, ticketId: string): boolean {
  if (w.seq <= t.seq) return false;
  const ids = w.data.payload.ticketIds;
  if (ids.includes(ticketId)) return true;
  if (ids.length > 0) return false;
  const dOf = (e: EntryOf<'report'>) => e.scope.deliverableId ?? e.data.from.deliverableId;
  const dt = dOf(t);
  const dw = dOf(w);
  if (dt && dw) return dt === dw; // the request is for the bound deliverable
  return w.data.from.sessionId === t.data.from.sessionId;
}

function ticketViews(state: State, tickets: TicketRef[]): TicketView[] {
  const acked = new Set(entriesOf(state, 'ack').map((a) => a.data.reportId));
  const ts = reportsOf(state, 'ticket_state');
  const work = reportsOf(state, 'work');
  return tickets.map((t) => {
    const mine = ts.filter((e) => e.data.payload.after.id === t.id);
    const last = mine[mine.length - 1];
    const lastDue = [...mine].reverse().find(workReportDue);
    const workReportMissing = !!lastDue && !work.some((w) => answers(w, lastDue, t.id));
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
  readiness: { total: number; exploring: number; implementing: number; ready: number };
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
          implementing: ds.filter((d) => d.status === 'implementing').length,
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

/** A bet the bet manager proposed that the tree manager has not committed yet (flow 2): shown so the user sees it. */
export type ProposedBet = {
  reportId: ID;
  bet: Bet;
  deliverables: Deliverable[];
  reason: string;
  proposedBy: string;
  targetTitle: string | null;
  /** Older pending proposals for the same bet id that this one revises. */
  supersedes: ID[];
  /** The tree manager's summary when it acked the proposal needs_followup instead of committing it. */
  followup: string | null;
};

/** The latest pending (or needs_followup) bet_proposal per bet id that is not a committed bet, oldest bet first. */
export function selectProposedBets(state: State): ProposedBet[] {
  const committed = new Set(state.bets.map((b) => b.id));
  const pending = new Set(selectPending(state).map((r) => r.id));
  const followups = new Map(selectFollowups(state).map((f) => [f.report.id, f.ack.data.summary]));
  const byBet = new Map<ID, ProposedBet>();
  for (const r of entriesOf(state, 'report')) {
    const p = r.data.payload;
    if (p.kind !== 'bet_proposal' || committed.has(p.bet.id) || (!pending.has(r.id) && !followups.has(r.id))) continue;
    const prev = byBet.get(p.bet.id);
    byBet.set(p.bet.id, {
      reportId: r.id, bet: p.bet, deliverables: p.deliverables, reason: p.reason, proposedBy: r.actor,
      targetTitle: state.nodes.find((n) => n.id === p.bet.targetNodeId)?.title ?? null,
      supersedes: prev ? [...prev.supersedes, prev.reportId] : [],
      followup: followups.get(r.id) ?? null,
    });
  }
  return [...byBet.values()];
}

/** One line per row: id, kind, status and its one-liner title (the page and prompts show the same text). */
export const deliverableLine = (d: Deliverable): string => `${d.id} (${d.spec.kind}, ${d.status}): ${d.title || '(no one-liner yet)'}`;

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

// ---------------------------------------------------------------- review context

export type ReviewDeliverable = {
  id: ID;
  title: string;
  kind: Spec['kind'];
  status: Deliverable['status'];
  linearProject: Deliverable['linearProject'];
  tickets: { id: ID; latest: TicketState | null }[];
  /** Work reports for this deliverable (scope or sender), oldest first: what was built, never evidence (SPEC §6.3). */
  workReportIds: ID[];
};
export type ReviewContext = {
  bet: Bet;
  resultsSheetUrl: string | null;
  runs: { id: ID; participant: string; planVersion: number }[];
  deliverables: ReviewDeliverable[];
};

/**
 * What the reviewer (and the page's review section) needs beside the frozen runs: the results sheet and the execution
 * context per deliverable (one-liner, status, Linear project, newest observed ticket state, work report ids).
 */
export function selectReviewContext(state: State, betId: ID): ReviewContext | null {
  const bet = state.bets.find((b) => b.id === betId);
  if (!bet) return null;
  const work = reportsOf(state, 'work').filter((w) => reportBelongsToBet(state, w, betId));
  return {
    bet,
    resultsSheetUrl: bet.resultsSheetUrl,
    runs: entriesOf(state, 'run').filter((r) => r.data.snapshot.betId === betId).map((r) => ({ id: r.id, participant: r.data.participant, planVersion: r.data.snapshot.planVersion })),
    deliverables: deliverablesOf(state, betId).map((d) => ({
      id: d.id,
      title: d.title,
      kind: d.spec.kind,
      status: d.status,
      linearProject: d.linearProject,
      tickets: ticketViews(state, d.tickets).map((t) => ({ id: t.id, latest: t.latest })),
      workReportIds: work.filter((w) => (w.scope.deliverableId ?? w.data.from.deliverableId) === d.id).map((w) => w.id),
    })),
  };
}

// ---------------------------------------------------------------- diff

export const MATERIAL_FIELDS = {
  // A review's tree update is a stage plus the evidence it cites and, often, a narrowed verification scope.
  node: ['title', 'problem', 'candidateSolution', 'context', 'stage', 'verificationScope', 'evidenceIds', 'dependsOnIds', 'criterion', 'parentId'],
  bet: ['hypothesis', 'protocol', 'phase', 'review'],
  deliverable: ['title', 'spec', 'status'],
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
    return d ? (d.title || `${d.spec.kind} (${d.betId})`) : null;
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

export type BetDiff = TreeDiff & {
  /** The bet was closed and the window ends at the batch that closed it. */
  closed: boolean;
  /** Change entries in the window that cite one of this bet's reports, or that change the bet or its deliverables. */
  fromThisBet: ID[];
};

/**
 * The tree diff to show beside a bet (SPEC §7 "Latest tree diff", §7.1 Closed "tree diff", §2.1 step 8): material
 * changes under the bet's root from the batch that created the bet (startSeq is that batch's first entry, so
 * fromSeq = startSeq - 1 keeps it) up to now, or, for a closed bet, up to the last entry of the batch that closed it
 * (entries of one apply share `at`), so a historical diff does not keep growing.
 */
export function selectBetDiff(state: State, betId: ID): BetDiff | null {
  const bet = state.bets.find((b) => b.id === betId);
  if (!bet) return null;
  const fromSeq = Math.max(0, bet.startSeq - 1);
  let toSeq: number | undefined;
  if (bet.phase === 'closed') {
    const closing = entriesOf(state, 'change')
      .filter((c) => c.data.entity === 'bet' && c.data.entityId === betId && field(c.data.after, 'phase') === 'closed' && field(c.data.before, 'phase') !== 'closed')
      .pop();
    if (closing) {
      let end = closing.seq;
      for (const e of [...state.entries].sort(bySeq)) if (e.seq === end + 1 && e.at === closing.at) end = e.seq;
      toSeq = end;
    }
  }
  const diff = selectDiff(state, bet.rootId, fromSeq, toSeq);
  const betReports = new Set(entriesOf(state, 'report').filter((r) => reportBelongsToBet(state, r, betId)).map((r) => r.id));
  const dIds = new Set(deliverablesOf(state, betId).map((d) => d.id));
  const fromThisBet: ID[] = [];
  for (const g of diff.groups) {
    const own = (g.entity === 'bet' && g.entityId === betId) || (g.entity === 'deliverable' && dIds.has(g.entityId));
    for (const c of g.changes) if (own || c.sourceIds.some((id) => betReports.has(id))) fromThisBet.push(c.entryId);
  }
  return { ...diff, closed: toSeq !== undefined, fromThisBet };
}

/** Short display text for a changed field's value (values are untyped JSON). */
export function diffValueText(v: unknown, n = 140): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string') return clip(v, n);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.length ? clip(v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(', '), n) : '[]';
  const o = v as Record<string, unknown>;
  if (typeof o.verdict === 'string') return clip(`${o.verdict}${typeof o.summary === 'string' ? ` — ${o.summary}` : ''}`, n);
  if (typeof o.kind === 'string' && ['person', 'communication', 'flow', 'cta', 'artifact'].includes(o.kind)) {
    try { return clip(specSummary(o as Spec), n); } catch { /* fall through */ }
  }
  return clip(JSON.stringify(v), n);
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

/** One execution-context line for the reviewer: one-liner, status, Linear project, observed ticket states, work reports. */
function reviewDeliverableLine(d: ReviewDeliverable): string {
  const parts = [
    d.linearProject ? `Linear project ${d.linearProject.name} ${d.linearProject.url}` : 'no Linear project',
    d.tickets.length ? `tickets ${d.tickets.map((t) => `${t.id} ${t.latest ? `${t.latest.name} (${t.latest.type})` : 'no observed status'}`).join(', ')}` : 'no tickets',
    d.workReportIds.length ? `work reports ${d.workReportIds.join(', ')}` : 'no work reports',
  ];
  return `- ${d.id}${d.title ? ` "${d.title}"` : ''} (${d.kind}, ${d.status}; ${parts.join('; ')})`;
}
/** How a bet starts (flow 2): vague one-liners that exploration sharpens. */
const SHAPE_VAGUE = `Start vague: a one-line hypothesis and, per deliverable, a one-liner \`title\` of what the experiment needs from it (an outcome bet: one each of person, communication, flow and cta; an output bet: one artifact), every row status exploring with its spec fields left empty and an empty protocol. Exploration sharpens them later.`;

/** How both managers read an exploration prototype: code is what exists, the user's own turns are the intent. */
const readPrototypes = (turns: string) => `Read each prototype two ways. Its code shows what exists, never the intent. The user's own messages in the Claude Code sessions that built it are the intent: list them with ${turns} (it keeps only what the user typed, skipping plugin wakes, hook feedback, compaction summaries, subagent turns and tool results, each with its file:line). Claude's replies show what was built, not what was meant. Quote the user's words in a context report (refs: the file:line; for the tree manager when they bear on a node), and turn them into sharper one-liners: a plan_patch, or a revised bet_proposal while the bet is still pending.`;

/** A path as one shell word: bare when it has only safe characters, else single-quoted. */
function shellWord(p: string): string {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`;
}

/** A copy-ready role prompt: absolute workspace path, stable IDs, skill names, the /org-attach line, latest handoff. */
export function renderStartPrompt(state: State, input: PromptInput): string {
  const { role, workspacePath: ws } = input;
  // The workspace need not be the organizer repo, so commands name the CLI by its own path and the
  // workspace by --workspace (a bare `bin/org` after `cd <ws>` only works when the workspace is the repo).
  // Without orgBin (an older server) fall back to `cd <ws> && bin/org`, which works when the workspace is the repo.
  const org = (cmd: string) => input.orgBin
    ? `${shellWord(input.orgBin)} ${cmd} --workspace ${shellWord(ws)}`
    : `cd ${shellWord(ws)} && bin/org ${cmd}`;
  const purpose = input.purpose ?? (role === 'tree-manager' && state.nodes.length === 0 ? 'seed' : role === 'bet-manager' && !input.betId ? 'new-bet' : DEFAULT_PURPOSE[role]);
  const bet = input.betId ? state.bets.find((b) => b.id === input.betId) : undefined;
  const deliverable = input.deliverableId ? state.deliverables.find((d) => d.id === input.deliverableId) : undefined;
  const betId = input.betId ?? deliverable?.betId;
  const node = input.nodeId ? state.nodes.find((n) => n.id === input.nodeId) : undefined;
  // A next-bet prompt's betId names the PREVIOUS bet (the handoff's source); the fresh session always binds a new id.
  const newBet = role === 'bet-manager' && ((purpose === 'new-bet' && !input.betId) || purpose === 'next-bet');

  const attachBet = role === 'tree-manager' ? undefined : newBet ? '<new-bet-id>' : betId;
  const attachArgs = [role, attachBet, role === 'execution' ? input.deliverableId : undefined].filter(Boolean).join(' ');
  const L: string[] = [];
  L.push(`You are the organizer ${role} (${purpose}). Workspace: ${ws}`);
  if (newBet) {
    const taken = [...state.bets.map((b) => b.id), ...selectProposedBets(state).map((p) => `${p.bet.id} (proposed)`)];
    L.push(`First agree a new stable bet ID with the user (e.g. a UUID); other bets may be shaped in parallel, so never reuse one.${taken.length ? ` Bet ids already taken: ${taken.join(', ')}.` : ''} Then print the exact line /org-attach bet-manager <id> --workspace ${shellWord(ws)} with the agreed id for the user to type.`);
  }
  // A slash command inside a pasted prompt is only text to the model, which cannot run it: the user types it.
  L.push(`Attach first: the user types /org-attach ${attachArgs} --workspace ${shellWord(ws)} as its own message (you cannot run a slash command). If it has not been typed, ask for it before you report or write.`);
  L.push(`Read state: ${org('read')} (or read ${ws}/.organizer/workspace.json, field "state"). Never edit that file.`);
  L.push(role === 'tree-manager'
    ? `Write: ${org('apply <batch.json>')} (expectedRevision required; ack each report you reconcile). Pending reports: ${org('pending')}. Preserve the user's rant, each correction and each quoted message as a context report first: ${org('submit <report.json>')}.`
    : `Report: write the report JSON, then run ${org('submit <report.json>')}. Only the tree manager changes canonical state.`);
  // The user-turns helper ships beside bin/org; without orgBin the workspace is the organizer repo.
  const turns = input.orgBin
    ? `node ${shellWord(input.orgBin.replace(/\/bin\/org$/, '/scripts/user-turns.mjs'))} <path>`
    : `cd ${shellWord(ws)} && node scripts/user-turns.mjs <path>`;
  if (role === 'tree-manager') {
    L.push(`Codebase: when the user says "read my codebase at <path>", read the code there as what exists (an artifact entry, at most prototyped), and list the user's own messages from that repo's Claude Code sessions with ${turns}; those messages are the intent: quote each one you rely on in a context report with its file:line, then propose the tree change and apply it only once the user accepts. Code and Claude's replies show what was built, never the user's intent.`);
  }
  const skills = ROLE_SKILLS[role];
  L.push(skills.length ? `Load skills: ${skills.join(', ')}.` : `No organizer skills: use your normal coding tools and conventions.`);

  const ids: string[] = [];
  if (node) ids.push(`node ${node.id} "${node.title}" (${node.kind}, ${node.stage}, root ${rootOf(state, node.id) ?? '?'})`);
  else if (input.nodeId) ids.push(`node ${input.nodeId}`);
  if (betId && purpose !== 'next-bet') {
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
      L.push(`Task: read all pending reports (${org('pending')}), reconcile them into nodes, bets and deliverables with reconcile-tree / verify-node, and ack each in the same batch.${betId ? ` Start with reports for bet ${betId}.` : ''}`);
      break;
    case 'new-bet':
      L.push(`Task: shape a new bet${node ? ` targeting node ${node.id}` : ''} with shape-bet: the user will describe the opportunity, desired outcome, time and people. Submit a bet_proposal report; the tree manager commits it.`);
      L.push(SHAPE_VAGUE);
      break;
    case 'next-bet': {
      const h = latestHandoff(state, input.betId);
      const prev = h?.bet ?? (input.betId ? state.bets.find((b) => b.id === input.betId) : undefined);
      if (prev) {
        const stage = (id: ID) => {
          const n = state.nodes.find((x) => x.id === id);
          return n ? `${n.id} ${n.stage} (${clip(n.title, 60)})` : `${id} missing`;
        };
        L.push(`Previous bet ${prev.id} "${prev.title}" (${prev.review?.verdict ?? `no review, ${prev.phase}`}); its hypothesis: ${prev.hypothesis}`);
        L.push(`Tree now (root ${prev.rootId}): ${[...new Set([prev.targetNodeId, ...prev.scopeNodeIds])].map(stage).join('; ')}.`);
      }
      L.push(h ? `Handoff from bet ${h.bet.id}:\n${h.context}` : `No stored next-bet handoff yet; ask the user for context.`);
      L.push(`Task: propose a NEW bet${prev ? ` (not a change to ${prev.id})` : ''} derived from the tree and this handoff with shape-bet: a one-liner hypothesis and one-liner deliverables (each a short title, status exploring, no Linear project or tickets yet). Submit a bet_proposal report for the new bet ID${prev ? `, citing ${prev.id}'s review in its reason` : ''}; the tree manager commits it.`);
      L.push(SHAPE_VAGUE);
      break;
    }
    case 'explore': {
      const proposed = !bet && betId ? selectProposedBets(state).find((p) => p.bet.id === betId) : undefined;
      const shown = bet ?? proposed?.bet;
      const rows = bet ? deliverablesOf(state, bet.id) : proposed?.deliverables ?? [];
      L.push(`Task: explore bet ${betId ?? '?'} with explore-bet: find out how its deliverables will let us run an experiment with real users that collects the results we want, to sharpen or invalidate the hypothesis. Work backward from the person, prototype or read prototypes, and submit each meaningful discovery (prototype_review / plan_patch / context).`);
      if (shown) L.push(`Hypothesis: ${shown.hypothesis || '(none yet)'}\nDeliverables:\n${rows.map((d) => `- ${deliverableLine(d)}`).join('\n') || '- none'}`);
      if (proposed) L.push(`Bet ${betId} is still a pending proposal (${proposed.reportId}): revise it with a bet_proposal of the same id, not a plan_patch, until the tree manager commits it.`);
      L.push(readPrototypes(turns));
      L.push(`To finish exploring, follow specify-deliverables: link the bet to a Linear initiative (DREAM) with an explore project for explore tickets, publish the empty results sheet as a Claude artifact, and give each deliverable its Linear project and tickets; report every id and URL in a plan_patch. A deliverable leaves exploring only with its project and tickets; an outcome bet leaves explore only with its results sheet.`);
      break;
    }
    case 'refine-plan':
      L.push(`Task: refine bet ${betId ?? '?'}'s plan with specify-deliverables: give each ready deliverable its Linear project inside the bet's initiative and its tickets with the Linear MCP (DREAM), and submit a plan_patch on plan v${bet?.planVersion ?? '?'} with their ids and URLs.`);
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
      const rc = betId ? selectReviewContext(state, betId) : null;
      if (rc) {
        L.push(`Hypothesis: ${rc.bet.hypothesis}`);
        L.push(rc.resultsSheetUrl
          ? `Results sheet: ${rc.resultsSheetUrl} (what to collect from the participant; fill it from the user's notes).`
          : `Results sheet: none linked yet; ask the user for it, else fill results against the frozen protocol.`);
        if (rc.deliverables.length) L.push(`Execution context (what was built: progress, never evidence):\n${rc.deliverables.map(reviewDeliverableLine).join('\n')}`);
      }
      const runs = rc?.runs ?? entriesOf(state, 'run').filter((r) => r.data.snapshot.betId === betId).map((r) => ({ id: r.id, participant: r.data.participant, planVersion: r.data.snapshot.planVersion }));
      L.push(runs.length
        ? `Frozen runs: ${runs.map((r) => `${r.id} (${r.participant}, plan v${r.planVersion})`).join(', ')}.`
        : `No frozen run yet: submit a run_request (expectedPlanVersion ${bet?.planVersion ?? '?'}) and wait for the tree manager to freeze it before you submit results.`);
      L.push(`Task: the user will paste notes. Fill results with fill-results (submit a results report against a frozen run), then recommend a verdict with review-bet (review report with real evidence IDs and nextBetContext).`);
      break;
    }
  }
  return L.join('\n');
}

// ---------------------------------------------------------------- outcome bet tracker (flow 3)

/**
 * A deliverable's pipeline: exploring (a one-liner being shaped) → implementing (its Linear project is specified and its
 * tickets are made; the reducer refuses the move without both) → ready (readiness evidence). Ticket status is never
 * stored on the deliverable: it is the newest observed `ticket_state` report for each linked ticket.
 */
export const PIPELINE = ['exploring', 'implementing', 'ready'] as const;

/** done/total of a ticket list: canceled and duplicate tickets leave the total; done is a completed state type; a ticket with no observed status counts as not done. */
export function ticketProgress(tickets: TicketView[]): { done: number; total: number } {
  const counted = tickets.filter((t) => !(t.latest && (t.latest.type === 'canceled' || t.latest.type === 'duplicate')));
  return { done: counted.filter((t) => t.latest?.type === 'completed').length, total: counted.length };
}

/** A ticket found in a linked Linear project by /org-sync (a `linear-discovered:<project>:<ticket>` context report) and not linked yet. */
export type UnlinkedTicket = { ticketId: string; reportId: ID; uri: string | null };

export type TrackerRow = {
  id: ID;
  kind: Spec['kind'];
  /** The one-liner (Deliverable.title); empty while not yet written. */
  oneLiner: string;
  /** Spec summary, shown when the one-liner is empty. */
  summary: string;
  status: Deliverable['status'];
  project: Deliverable['linearProject'];
  tickets: TicketView[];
  done: number;
  total: number;
  unlinked: UnlinkedTicket[];
  /** The smallest step that moves this row along its pipeline. */
  next: string;
};
export type BetTracker = {
  betId: ID;
  title: string;
  kind: Bet['kind'];
  phase: Bet['phase'];
  initiative: Bet['linearInitiative'];
  resultsSheetUrl: string | null;
  exploreProject: Bet['exploreProject'];
  explore: { tickets: TicketView[]; done: number; total: number; unlinked: UnlinkedTicket[] };
  rows: TrackerRow[];
  /** Counts per pipeline status. */
  pipeline: Record<(typeof PIPELINE)[number], number>;
  /** What the bet is missing for its Linear contract: initiative, results sheet, one-liners. */
  gaps: string[];
};

function unlinkedIn(state: State, projectId: string | undefined, linked: Set<string>): UnlinkedTicket[] {
  if (!projectId) return [];
  const prefix = `linear-discovered:${projectId}:`;
  const out: UnlinkedTicket[] = [];
  for (const r of reportsOf(state, 'context')) {
    const key = r.data.dedupeKey;
    if (!key?.startsWith(prefix)) continue;
    const ticketId = key.slice(prefix.length);
    if (linked.has(ticketId) || out.some((u) => u.ticketId === ticketId)) continue;
    out.push({ ticketId, reportId: r.id, uri: r.data.payload.kind === 'context' ? r.data.payload.refs[0]?.uri ?? null : null });
  }
  return out;
}

function rowNext(d: Deliverable, done: number, total: number): string {
  if (d.status === 'ready') return 'ready';
  if (d.status === 'implementing') return total > 0 && done === total ? 'all tickets done: show readiness evidence' : `do each ticket (${total - done} left)`;
  if (!d.title) return 'write its one-liner';
  if (!d.linearProject) return 'specify its Linear project';
  if (d.tickets.length === 0) return 'make its tickets in the project';
  return 'project and tickets made: move to implementing';
}

/** The outcome bet tracker: the bet's Linear links and one pipeline row per deliverable with its tickets' latest Linear status. */
export function selectBetTracker(state: State, betId: ID): BetTracker | null {
  const bet = state.bets.find((b) => b.id === betId);
  if (!bet) return null;
  const ds = deliverablesOf(state, betId);
  const allLinked = new Set([...bet.exploreTickets, ...ds.flatMap((d) => d.tickets)].map((t) => t.id));
  const rows: TrackerRow[] = ds.map((d) => {
    const tickets = ticketViews(state, d.tickets);
    const { done, total } = ticketProgress(tickets);
    return {
      id: d.id, kind: d.spec.kind, oneLiner: d.title, summary: specSummary(d.spec), status: d.status, project: d.linearProject,
      tickets, done, total, unlinked: unlinkedIn(state, d.linearProject?.id, allLinked), next: rowNext(d, done, total),
    };
  });
  const exploreTickets = ticketViews(state, bet.exploreTickets);
  const gaps: string[] = [];
  if (!bet.linearInitiative) gaps.push('no Linear initiative linked');
  if (bet.kind === 'outcome' && !bet.resultsSheetUrl) gaps.push('no results sheet (an outcome bet leaves explore only with it)');
  if (bet.exploreTickets.length > 0 && !bet.exploreProject) gaps.push('explore tickets without an explore project');
  const missing = ds.filter((d) => !d.title).map((d) => d.id);
  if (missing.length && bet.phase !== 'explore') gaps.push(`one-liner missing: ${missing.join(', ')}`);
  return {
    betId, title: bet.title, kind: bet.kind, phase: bet.phase, initiative: bet.linearInitiative, resultsSheetUrl: bet.resultsSheetUrl,
    exploreProject: bet.exploreProject,
    explore: { tickets: exploreTickets, ...ticketProgress(exploreTickets), unlinked: unlinkedIn(state, bet.exploreProject?.id, allLinked) },
    rows,
    pipeline: { exploring: rows.filter((r) => r.status === 'exploring').length, implementing: rows.filter((r) => r.status === 'implementing').length, ready: rows.filter((r) => r.status === 'ready').length },
    gaps,
  };
}
