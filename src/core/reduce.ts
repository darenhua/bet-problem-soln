// Pure reducer + invariants (SPEC §3, §4.1). No I/O, clocks or randomness: the shell supplies ApplyMeta.
import {
  ApplyRequest as ApplyRequestSchema,
  BET_MATERIAL,
  OrgError,
  type ApplyMeta,
  type ApplyRequest,
  type ApplyResult,
  type Receipt,
  type Bet,
  type Binding,
  type Command,
  type Deliverable,
  type Entry,
  type EntryData,
  type EntryOf,
  type ID,
  type ProblemNode,
  type Report,
  type RunSnapshot,
  type Scope,
  type State,
  type WorkspaceDoc,
} from './types';

// ---------- small pure helpers ----------

/** Canonical JSON: object keys sorted, undefined dropped (so digests ignore key order). */
export function canonical(value: unknown): string {
  if (typeof value === 'number' && !Number.isFinite(value)) invalid(`non-finite number ${value} is not valid JSON`);
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(v => (v === undefined ? 'null' : canonical(v))).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter(k => obj[k] !== undefined).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(',')}}`;
}

/** Stable 64-bit digest (two FNV-1a passes) of the canonical JSON. */
export function digest(value: unknown): string {
  const text = canonical(value);
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
    b = (b ^ (b >>> 15)) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

const equal = (x: unknown, y: unknown) => canonical(x) === canonical(y);
const clone = <T>(v: T): T => structuredClone(v);

function invalid(message: string, details: string[] = []): never {
  throw new OrgError('invalid', message, details);
}

// ---------- read helpers over a state ----------

type Index = {
  nodes: Map<ID, ProblemNode>;
  bets: Map<ID, Bet>;
  deliverables: Map<ID, Deliverable>;
  entries: Map<ID, Entry>;
};
function index(state: State): Index {
  return {
    nodes: new Map(state.nodes.map(n => [n.id, n])),
    bets: new Map(state.bets.map(b => [b.id, b])),
    deliverables: new Map(state.deliverables.map(d => [d.id, d])),
    entries: new Map(state.entries.map(e => [e.id, e])),
  };
}

/** Root of a node by walking parents; null when the chain is broken or cyclic. */
function rootOf(nodes: Map<ID, ProblemNode>, id: ID): ID | null {
  const seen = new Set<ID>();
  let cur = nodes.get(id);
  while (cur) {
    if (seen.has(cur.id)) return null;
    seen.add(cur.id);
    if (cur.parentId === null) return cur.id;
    cur = nodes.get(cur.parentId);
  }
  return null;
}

const isEntryKind = <K extends EntryData['kind']>(e: Entry | undefined, kind: K): e is EntryOf<K> => !!e && e.data.kind === kind;

/** Reports that are progress or hearsay, never evidence for a stage, readiness or a verdict (SPEC §6.3). */
const WEAK_REPORTS = new Set<Report['kind']>(['ticket_state', 'work', 'context', 'bet_proposal', 'plan_patch', 'run_request']);
/** Entries that may be cited as evidence: artifacts, reviews, runs, observations and results/review/prototype reports. */
function isStrongEvidence(e: Entry | undefined): boolean {
  if (!e) return false;
  if (e.data.kind === 'report') return !WEAK_REPORTS.has(e.data.payload.kind);
  return e.data.kind === 'artifact' || e.data.kind === 'artifact_review' || e.data.kind === 'run' || e.data.kind === 'observation';
}

/**
 * Whether an evidence entry belongs to bet `betId`: a run frozen for it, an observation of one of its runs,
 * a results / prototype_review report, or an artifact / artifact_review entry scoped to it (by betId, or by one of
 * its deliverables). A review report never counts: it is the verdict, not evidence for it.
 */
function isBetEvidence(ix: Index, e: Entry | undefined, betId: ID): boolean {
  if (!e || !isStrongEvidence(e)) return false;
  if (e.data.kind === 'run') return e.data.snapshot.betId === betId;
  if (e.data.kind === 'observation') {
    const run = ix.entries.get(e.data.runId);
    return run?.data.kind === 'run' && run.data.snapshot.betId === betId;
  }
  // A review report is the verdict itself, not evidence for it; results / prototype_review reports and the bet's
  // own artifact and artifact_review entries count when scoped to the bet (by betId, or by one of its deliverables).
  if (e.data.kind === 'report' && e.data.payload.kind === 'review') return false;
  const scoped = e.scope.betId ?? (e.scope.deliverableId ? ix.deliverables.get(e.scope.deliverableId)?.betId : undefined);
  return scoped === betId;
}

/** The root an entry belongs to, derived from its scope; null when the scope names nothing resolvable. */
function entryRoot(ix: Index, e: Entry): ID | null {
  const s = e.scope;
  if (s.rootId) return s.rootId;
  const betId = s.betId ?? (s.deliverableId ? ix.deliverables.get(s.deliverableId)?.betId : undefined);
  if (betId && ix.bets.has(betId)) return ix.bets.get(betId)!.rootId;
  if (s.nodeId) return rootOf(ix.nodes, s.nodeId);
  return null;
}

/** Scope ids must exist and agree with each other. `allowBets`/`allowDeliverables`: provisional ids from a proposal. */
function checkScopeConsistent(ix: Index, scope: Scope, allowBets = new Set<ID>(), allowDeliverables = new Set<ID>()): void {
  if (scope.rootId !== undefined) {
    const r = ix.nodes.get(scope.rootId);
    if (!r) throw new OrgError('not_found', `root ${scope.rootId} does not exist`);
    if (r.parentId !== null) invalid(`scope rootId ${scope.rootId} is not a root node`);
  }
  if (scope.nodeId !== undefined) {
    if (!ix.nodes.has(scope.nodeId)) throw new OrgError('not_found', `node ${scope.nodeId} does not exist`);
    if (scope.rootId && rootOf(ix.nodes, scope.nodeId) !== scope.rootId) invalid(`scope node ${scope.nodeId} is not under root ${scope.rootId}`);
  }
  if (scope.betId !== undefined) {
    const b = ix.bets.get(scope.betId);
    if (!b && !allowBets.has(scope.betId)) throw new OrgError('not_found', `bet ${scope.betId} does not exist`);
    if (b && scope.rootId && b.rootId !== scope.rootId) invalid(`scope bet ${scope.betId} is not under root ${scope.rootId}`);
  }
  if (scope.deliverableId !== undefined) {
    const d = ix.deliverables.get(scope.deliverableId);
    if (!d && !allowDeliverables.has(scope.deliverableId)) throw new OrgError('not_found', `deliverable ${scope.deliverableId} does not exist`);
    if (d && scope.betId && d.betId !== scope.betId) invalid(`scope deliverable ${scope.deliverableId} belongs to ${d.betId}, not ${scope.betId}`);
  }
}

// ---------- invariants (whole-state) ----------

export function validate(state: State): string[] {
  const errors: string[] = [];
  const ix = index(state);
  const dupes = (kind: string, ids: ID[]) => {
    const seen = new Set<ID>();
    for (const id of ids) {
      if (seen.has(id)) errors.push(`duplicate ${kind} id ${id}`);
      seen.add(id);
    }
  };
  dupes('node', state.nodes.map(n => n.id));
  dupes('bet', state.bets.map(b => b.id));
  dupes('deliverable', state.deliverables.map(d => d.id));
  dupes('entry', state.entries.map(e => e.id));

  // nodes: parent edges, roots, dependencies, evidence
  for (const n of state.nodes) {
    if (n.parentId !== null && !ix.nodes.has(n.parentId)) errors.push(`node ${n.id}: parent ${n.parentId} does not exist`);
    if (n.parentId === n.id) errors.push(`node ${n.id}: is its own parent`);
    if (rootOf(ix.nodes, n.id) === null && (n.parentId === null || ix.nodes.has(n.parentId))) errors.push(`node ${n.id}: parent chain has a cycle`);
    const root = rootOf(ix.nodes, n.id);
    for (const dep of n.dependsOnIds) {
      if (!ix.nodes.has(dep)) errors.push(`node ${n.id}: dependency ${dep} does not exist`);
      else if (dep === n.id) errors.push(`node ${n.id}: depends on itself`);
      else if (root && rootOf(ix.nodes, dep) !== root) errors.push(`node ${n.id}: dependency ${dep} is under another root`);
    }
    for (const ev of n.evidenceIds) {
      const e = ix.entries.get(ev);
      if (!e) errors.push(`node ${n.id}: evidence ${ev} is not an entry`);
      else if (root && entryRoot(ix, e) && entryRoot(ix, e) !== root) errors.push(`node ${n.id}: evidence ${ev} belongs to another root`);
    }
    if (['prototyped', 'supported', 'verified', 'invalidated'].includes(n.stage)) {
      if (n.evidenceIds.length === 0) errors.push(`node ${n.id}: stage ${n.stage} requires evidence ids`);
      else if (!n.evidenceIds.some(id => isStrongEvidence(ix.entries.get(id))))
        errors.push(`node ${n.id}: stage ${n.stage} needs an artifact, run, observation or results/review report; ticket status, work and context reports are progress, not evidence`);
    }
  }
  // dependency cycles
  {
    const state2 = new Map<ID, 0 | 1 | 2>();
    const visit = (id: ID, path: ID[]): void => {
      const s = state2.get(id);
      if (s === 2) return;
      if (s === 1) {
        errors.push(`dependency cycle: ${[...path, id].join(' -> ')}`);
        return;
      }
      state2.set(id, 1);
      for (const d of ix.nodes.get(id)?.dependsOnIds ?? []) if (ix.nodes.has(d)) visit(d, [...path, id]);
      state2.set(id, 2);
    };
    for (const n of state.nodes) visit(n.id, []);
  }

  // bets
  for (const b of state.bets) {
    const root = ix.nodes.get(b.rootId);
    if (!root) errors.push(`bet ${b.id}: root ${b.rootId} does not exist`);
    else if (root.parentId !== null) errors.push(`bet ${b.id}: rootId ${b.rootId} is not a root node`);
    for (const id of [b.targetNodeId, ...b.scopeNodeIds]) {
      if (!ix.nodes.has(id)) errors.push(`bet ${b.id}: node ${id} does not exist`);
      else if (rootOf(ix.nodes, id) !== b.rootId) errors.push(`bet ${b.id}: node ${id} is not under root ${b.rootId}`);
    }
    if (b.review) {
      for (const ev of b.review.evidenceIds) {
        const e = ix.entries.get(ev);
        if (!e) errors.push(`bet ${b.id}: review evidence ${ev} is not an entry`);
        else if (entryRoot(ix, e) && entryRoot(ix, e) !== b.rootId) errors.push(`bet ${b.id}: review evidence ${ev} belongs to another root`);
      }
      if (b.review.verdict !== 'inconclusive' && !b.review.evidenceIds.some(id => isStrongEvidence(ix.entries.get(id))))
        errors.push(`bet ${b.id}: a ${b.review.verdict} verdict must cite actual evidence (observations, runs, results)`);
      else if (b.review.verdict !== 'inconclusive' && !b.review.evidenceIds.some(id => isBetEvidence(ix, ix.entries.get(id), b.id)))
        errors.push(`bet ${b.id}: a ${b.review.verdict} verdict must cite evidence from this bet (one of its runs, an observation of one, or a results/review/prototype_review report scoped to it); another bet's evidence does not decide it`);
    }
    if (b.phase === 'closed' && !b.review) errors.push(`bet ${b.id}: a closed bet needs a review (verdict may be inconclusive)`);
    const ds = state.deliverables.filter(d => d.betId === b.id);
    if (b.kind === 'outcome') {
      for (const k of ['person', 'communication', 'flow', 'cta'] as const)
        if (!ds.some(d => d.spec.kind === k)) errors.push(`outcome bet ${b.id}: missing a ${k} deliverable`);
    } else {
      if (!ds.some(d => d.spec.kind === 'artifact')) errors.push(`output bet ${b.id}: missing an artifact deliverable`);
      if (b.supportsDeliverableId !== null) {
        const sd = ix.deliverables.get(b.supportsDeliverableId);
        if (!sd) errors.push(`output bet ${b.id}: supported deliverable ${b.supportsDeliverableId} does not exist`);
        else {
          if (sd.betId === b.id) errors.push(`output bet ${b.id}: supports its own deliverable`);
          const parent = ix.bets.get(sd.betId);
          if (parent && parent.rootId !== b.rootId) errors.push(`output bet ${b.id}: cross-root support is out of scope`);
        }
      }
    }
  }
  // support cycles: edge output bet -> bet owning the supported deliverable
  for (const b of state.bets) {
    const seen = new Set<ID>([b.id]);
    let cur: Bet | undefined = b;
    while (cur && cur.kind === 'output' && cur.supportsDeliverableId) {
      const parentBetId: ID | undefined = ix.deliverables.get(cur.supportsDeliverableId)?.betId;
      if (!parentBetId) break;
      if (seen.has(parentBetId)) {
        errors.push(`support cycle through bet ${b.id}`);
        break;
      }
      seen.add(parentBetId);
      cur = ix.bets.get(parentBetId);
    }
  }

  // deliverables
  const ticketOwner = new Map<string, ID>();
  for (const d of state.deliverables) {
    const bet = ix.bets.get(d.betId);
    if (!bet) errors.push(`deliverable ${d.id}: bet ${d.betId} does not exist`);
    for (const t of d.tickets) {
      const owner = ticketOwner.get(t.id);
      if (owner && owner !== d.id) errors.push(`ticket ${t.id} is linked to both ${owner} and ${d.id}`);
      ticketOwner.set(t.id, d.id);
      for (const nid of t.nodeIds) if (!ix.nodes.has(nid)) errors.push(`deliverable ${d.id}: ticket ${t.id} node ${nid} does not exist`);
    }
    if (d.spec.kind === 'flow') for (const s of d.spec.solutions) if (!ix.nodes.has(s.nodeId)) errors.push(`deliverable ${d.id}: solution node ${s.nodeId} does not exist`);
    const dRoot = bet?.rootId;
    for (const a of d.selectedArtifactIds) {
      const e = ix.entries.get(a);
      if (!isEntryKind(e, 'artifact')) errors.push(`deliverable ${d.id}: selected artifact ${a} is not an artifact entry`);
      else if (dRoot && entryRoot(ix, e) && entryRoot(ix, e) !== dRoot) errors.push(`deliverable ${d.id}: artifact ${a} belongs to another root`);
    }
    for (const ev of d.readyEvidenceIds) {
      const e = ix.entries.get(ev);
      if (!e) errors.push(`deliverable ${d.id}: ready evidence ${ev} is not an entry`);
      else if (dRoot && entryRoot(ix, e) && entryRoot(ix, e) !== dRoot) errors.push(`deliverable ${d.id}: ready evidence ${ev} belongs to another root`);
    }
    if (d.status === 'ready' && d.readyEvidenceIds.length === 0) errors.push(`deliverable ${d.id}: ready requires readiness evidence`);
    if (d.status === 'ready' && d.readyEvidenceIds.length > 0 && !d.readyEvidenceIds.some(id => isStrongEvidence(ix.entries.get(id))))
      errors.push(`deliverable ${d.id}: ticket status and execution reports alone are not readiness evidence`);
  }

  // entries
  let lastSeq = 0;
  const acked = new Set<ID>();
  for (const e of state.entries) {
    if (e.seq <= lastSeq) errors.push(`entry ${e.id}: seq ${e.seq} is not increasing`);
    lastSeq = e.seq;
    const d = e.data;
    if (d.kind === 'artifact_review' && !isEntryKind(ix.entries.get(d.artifactId), 'artifact')) errors.push(`entry ${e.id}: artifact ${d.artifactId} is not an artifact entry`);
    if (d.kind === 'artifact' && d.supersedesId && !isEntryKind(ix.entries.get(d.supersedesId), 'artifact')) errors.push(`entry ${e.id}: supersedes ${d.supersedesId}, not an artifact`);
    if (d.kind === 'observation') {
      const run = ix.entries.get(d.runId);
      if (!isEntryKind(run, 'run')) errors.push(`entry ${e.id}: run ${d.runId} is not a run entry`);
      else {
        if (e.scope.betId && e.scope.betId !== run.data.snapshot.betId) errors.push(`entry ${e.id}: scoped to bet ${e.scope.betId}, but run ${d.runId} belongs to ${run.data.snapshot.betId}`);
        const p = run.data.snapshot.protocol;
        if (d.value.kind === 'question' && !p.questions.some(q => q.id === (d.value as { questionId: ID }).questionId)) errors.push(`entry ${e.id}: question ${d.value.questionId} is not in run ${d.runId}'s frozen protocol`);
        if (d.value.kind === 'metric' && !p.metrics.some(m => m.id === (d.value as { metricId: ID }).metricId)) errors.push(`entry ${e.id}: metric ${d.value.metricId} is not in run ${d.runId}'s frozen protocol`);
      }
      if (d.supersedesId) {
        const sup = ix.entries.get(d.supersedesId);
        if (!isEntryKind(sup, 'observation') || sup.data.runId !== d.runId) errors.push(`entry ${e.id}: supersedes ${d.supersedesId}, which is not an observation of the same run`);
      }
    }
    if (d.kind === 'ack') {
      if (!isEntryKind(ix.entries.get(d.reportId), 'report')) errors.push(`entry ${e.id}: ack target ${d.reportId} is not a report`);
      if (acked.has(d.reportId)) errors.push(`report ${d.reportId} is acked twice`);
      acked.add(d.reportId);
    }
    if (d.kind === 'change') for (const s of d.sourceIds) if (!ix.entries.has(s)) errors.push(`entry ${e.id}: source ${s} is not an entry`);
  }
  return errors;
}

// ---------- run snapshots ----------

export function snapshotRun(state: State, betId: string, artifactOverrides?: { deliverableId: string; artifactIds: string[] }[]): RunSnapshot {
  const bet = state.bets.find(b => b.id === betId);
  if (!bet) throw new OrgError('not_found', `bet ${betId} does not exist`);
  const ds = state.deliverables.filter(d => d.betId === betId);
  const entries = new Map(state.entries.map(e => [e.id, e]));
  for (const o of artifactOverrides ?? []) {
    if (!ds.some(d => d.id === o.deliverableId)) invalid(`artifact override: deliverable ${o.deliverableId} is not part of bet ${betId}`);
    for (const a of o.artifactIds) if (!isEntryKind(entries.get(a), 'artifact')) invalid(`artifact override: ${a} is not an artifact entry`);
  }
  return clone({
    betId: bet.id,
    planVersion: bet.planVersion,
    hypothesis: bet.hypothesis,
    claim: bet.kind === 'outcome' ? bet.outcome : bet.outputGoal,
    protocol: bet.protocol,
    targetNodeId: bet.targetNodeId,
    scopeNodeIds: bet.scopeNodeIds,
    deliverables: ds.map(d => ({
      id: d.id,
      spec: d.spec,
      artifactIds: artifactOverrides?.find(o => o.deliverableId === d.id)?.artifactIds ?? d.selectedArtifactIds,
      acceptance: d.acceptance,
    })),
  });
}

// ---------- the reducer ----------

const TREE_ONLY = new Set<Command['type']>(['node.put', 'bet.put', 'deliverable.put', 'entry.add', 'run.freeze', 'ack']);
const REPORT_ROLES: Partial<Record<Report['kind'], Binding['role'][]>> = {
  bet_proposal: ['bet-manager', 'tree-manager'],
  plan_patch: ['bet-manager', 'tree-manager'],
  results: ['reviewer', 'tree-manager'],
  review: ['reviewer', 'tree-manager'],
  run_request: ['reviewer', 'bet-manager', 'tree-manager'],
};

/** Duplicate detection for an incoming report. Returns the existing entry id to reuse, or null to append. */
function findDuplicate(state: State, payload: Report, dedupeKey: string | undefined): ID | null {
  const reports = state.entries.filter((e): e is EntryOf<'report'> => e.data.kind === 'report');
  const noTimestamp = payload.kind === 'ticket_state' && !payload.after.updatedAt;
  // Without a verified timestamp a key cannot tell A->B now from A->B earlier: dedupe only against the current state.
  if (dedupeKey && !noTimestamp) {
    const same = reports.find(e => e.data.dedupeKey === dedupeKey);
    if (same) {
      if (!equal(same.data.payload, payload)) throw new OrgError('conflict', `dedupeKey ${dedupeKey} already names a different report (${same.id}); use a new key`);
      return same.id;
    }
  }
  if (noTimestamp && payload.kind === 'ticket_state') {
    const latest = [...reports].reverse().find(e => e.data.payload.kind === 'ticket_state' && e.data.payload.after.id === payload.after.id);
    if (latest && latest.data.payload.kind === 'ticket_state' && latest.data.payload.after.stateId === payload.after.stateId) return latest.id;
  }
  return null;
}

/**
 * Self-contained checks on a bet_proposal / plan_patch, so the bet manager learns at submit time that a report can
 * never be committed (the tree manager's bet.put / deliverable.put would refuse it). They read only the report, the
 * committed nodes and the committed bet/rows it names: a row of another still-pending proposal (a concurrent bet)
 * stays legal. One-liners are enough: empty spec fields, acceptance and protocol are never demanded here.
 */
function rowProblems(ix: Index, betId: ID, rows: Deliverable[]): string[] {
  const out: string[] = [];
  for (const d of rows) {
    if (d.betId !== betId) out.push(`deliverable ${d.id} belongs to ${d.betId}, not ${betId}`);
    const owner = ix.deliverables.get(d.id)?.betId;
    if (owner && owner !== betId) out.push(`deliverable id ${d.id} already belongs to bet ${owner}; choose a new id`);
    const old = owner === betId ? ix.deliverables.get(d.id) : undefined;
    if (d.status !== 'exploring' && old?.status !== d.status && (!d.linearProject || d.tickets.length === 0))
      out.push(`deliverable ${d.id}: exploring ends when its Linear project is specified and its tickets are made (linearProject and at least one ticket)`);
    if (d.status !== 'exploring' && old?.status !== d.status && !d.title.trim())
      out.push(`deliverable ${d.id}: give it its one-liner title before it leaves exploring`);
  }
  return out;
}
function checkBetDesign(ix: Index, bet: Bet, rows: Deliverable[], oldPhase: Bet['phase'] | undefined, what: string): void {
  const out = rowProblems(ix, bet.id, rows);
  const root = ix.nodes.get(bet.rootId);
  if (!root) out.push(`root ${bet.rootId} does not exist`);
  else if (root.parentId !== null) out.push(`rootId ${bet.rootId} is not a root node`);
  for (const id of [bet.targetNodeId, ...bet.scopeNodeIds]) {
    if (!ix.nodes.has(id)) out.push(`node ${id} does not exist`);
    else if (root && rootOf(ix.nodes, id) !== bet.rootId) out.push(`node ${id} is not under root ${bet.rootId}`);
  }
  if (bet.kind === 'outcome') {
    for (const k of ['person', 'communication', 'flow', 'cta'] as const) if (!rows.some(d => d.spec.kind === k)) out.push(`an outcome bet needs a ${k} deliverable (a one-liner title is enough)`);
  } else if (!rows.some(d => d.spec.kind === 'artifact')) out.push(`an output bet needs an artifact deliverable (a one-liner title is enough)`);
  if (bet.kind === 'outcome' && (bet.phase === 'execute' || bet.phase === 'review') && (oldPhase ?? 'explore') === 'explore' && !bet.resultsSheetUrl)
    out.push(`an outcome bet moves from explore to ${bet.phase} only with its results sheet (resultsSheetUrl, a Claude artifact URL)`);
  if ((bet.phase === 'execute' || bet.phase === 'review') && (oldPhase ?? 'explore') === 'explore')
    for (const d of rows) if (!d.title.trim()) out.push(`deliverable ${d.id} needs its one-liner title before the bet leaves explore`);
  if (out.length) invalid(`${what} for bet ${bet.id} could not be committed: ${out.join('; ')}`, out);
}

function checkProposal(ix: Index, proposal: Extract<Report, { kind: 'bet_proposal' }>): void {
  const old = ix.bets.get(proposal.bet.id);
  if (!old && (proposal.bet.phase !== 'explore' || proposal.bet.review !== null))
    invalid(`bet_proposal for bet ${proposal.bet.id}: a new bet starts in phase explore with no review (the tree manager moves it on)`);
  checkBetDesign(ix, proposal.bet, proposal.deliverables, old?.phase, 'bet_proposal');
}

function checkPlanPatch(ix: Index, betId: ID, p: Extract<Report, { kind: 'plan_patch' }>): void {
  const bet = ix.bets.get(betId)!;
  if (p.basePlanVersion > bet.planVersion) invalid(`plan_patch basePlanVersion ${p.basePlanVersion} is ahead of bet ${betId}'s planVersion ${bet.planVersion}; read the state and patch the current plan`);
  const merged = { ...bet, ...p.patch } as Bet;
  // The bet's design after the upsert: rows not named stay as they are (CONTRACTS.md plan_patch).
  const kept = [...ix.deliverables.values()].filter(d => d.betId === betId && !p.deliverables.some(x => x.id === d.id));
  checkBetDesign(ix, merged, [...kept, ...p.deliverables], bet.phase, 'plan_patch');
}

/** Role-aware scope check for incoming reports (§3: provisional bet IDs from the proposer are allowed). */
function checkSubmitScope(ix: Index, actor: Binding, scope: Scope, payload: Report): void {
  const allowedRoles = REPORT_ROLES[payload.kind];
  if (allowedRoles && !allowedRoles.includes(actor.role)) throw new OrgError('forbidden', `${actor.role} may not submit a ${payload.kind} report`);
  const proposal = payload.kind === 'bet_proposal' ? payload : null;
  const provisionalBets = new Set<ID>();
  const provisionalDeliverables = new Set<ID>();
  if (proposal && (actor.role === 'tree-manager' || actor.role === 'bet-manager')) {
    if (ix.bets.has(proposal.bet.id) && actor.role !== 'tree-manager') invalid(`bet ${proposal.bet.id} already exists; propose a plan_patch instead`);
    provisionalBets.add(proposal.bet.id);
    for (const d of proposal.deliverables) {
      if (d.betId !== proposal.bet.id) invalid(`proposed deliverable ${d.id} belongs to ${d.betId}, not ${proposal.bet.id}`);
      provisionalDeliverables.add(d.id);
    }
  }
  if (actor.role === 'bet-manager' && actor.betId && !ix.bets.has(actor.betId)) provisionalBets.add(actor.betId); // reserved id
  if (actor.role !== 'tree-manager') {
    if (actor.betId) {
      const ownNewBet = proposal !== null && scope.betId === proposal.bet.id;
      if (scope.betId === undefined) invalid(`scope must name your bet ${actor.betId}`);
      if (scope.betId !== actor.betId && !ownNewBet) throw new OrgError('forbidden', `session is bound to bet ${actor.betId}, not ${scope.betId}`);
    }
    if (actor.deliverableId && scope.deliverableId && scope.deliverableId !== actor.deliverableId)
      throw new OrgError('forbidden', `session is bound to deliverable ${actor.deliverableId}, not ${scope.deliverableId}`);
  }
  checkScopeConsistent(ix, scope, provisionalBets, provisionalDeliverables);
  if (scope.deliverableId && !scope.betId && actor.betId) {
    const d = ix.deliverables.get(scope.deliverableId);
    if (d && d.betId !== actor.betId) throw new OrgError('forbidden', `deliverable ${scope.deliverableId} is not part of your bet ${actor.betId}`);
  }
  // results and review too: a reviewer attached without a bet id would otherwise file them under no bet at all.
  if (payload.kind === 'plan_patch' || payload.kind === 'run_request' || payload.kind === 'results' || payload.kind === 'review') {
    const proposed = scope.betId && !ix.bets.has(scope.betId)
      && [...ix.entries.values()].some(e => e.data.kind === 'report' && e.data.payload.kind === 'bet_proposal' && e.data.payload.bet.id === scope.betId);
    if (proposed) invalid(`bet ${scope.betId} is still a pending bet_proposal, not committed: submit a revised bet_proposal with the same bet id (or wait for the tree manager to commit it)`);
    if (!scope.betId || !ix.bets.has(scope.betId)) invalid(`a ${payload.kind} must be scoped to an existing bet`);
  }
  if (proposal) checkProposal(ix, proposal);
  if (payload.kind === 'plan_patch') checkPlanPatch(ix, scope.betId!, payload);
  const boundBet = actor.role === 'tree-manager' ? scope.betId : actor.betId ?? scope.betId;
  const checkRun = (runId: ID) => {
    const run = ix.entries.get(runId);
    if (!isEntryKind(run, 'run')) throw new OrgError('not_found', `run ${runId} does not exist; ask the manager to freeze the run first`);
    if (boundBet && run.data.snapshot.betId !== boundBet) throw new OrgError('forbidden', `run ${runId} belongs to bet ${run.data.snapshot.betId}, not ${boundBet}`);
    return run;
  };
  if (payload.kind === 'results') {
    const run = checkRun(payload.runId);
    const p = run.data.snapshot.protocol;
    for (const o of payload.observations) {
      if (o.value.kind === 'question' && !p.questions.some(q => q.id === (o.value as { questionId: ID }).questionId)) invalid(`results: question ${o.value.questionId} is not in run ${payload.runId}'s frozen protocol; record new questions as 'other'`);
      if (o.value.kind === 'metric' && !p.metrics.some(m => m.id === (o.value as { metricId: ID }).metricId)) invalid(`results: metric ${o.value.metricId} is not in run ${payload.runId}'s frozen protocol`);
      if (o.supersedesId) {
        const sup = ix.entries.get(o.supersedesId);
        if (!isEntryKind(sup, 'observation') || sup.data.runId !== payload.runId) invalid(`results: supersedesId ${o.supersedesId} is not an observation of run ${payload.runId}`);
      }
    }
  }
  if (payload.kind === 'review') {
    for (const r of payload.basedOnRunIds) checkRun(r);
    for (const ev of payload.recommendation.evidenceIds) if (!ix.entries.has(ev)) throw new OrgError('not_found', `evidence ${ev} is not an entry; persist results before reviewing`);
    // Refuse at the reviewer's submit what the tree manager's bet.put would refuse later (validate: Bet.review),
    // so the reviewer learns it in its own session instead of leaving an unstorable recommendation pending.
    const reviewBet = scope.betId ?? actor.betId;
    const { verdict, evidenceIds } = payload.recommendation;
    if (reviewBet && ix.bets.has(reviewBet) && verdict !== 'inconclusive' && !evidenceIds.some(id => isBetEvidence(ix, ix.entries.get(id), reviewBet)))
      invalid(`a ${verdict} review must cite evidence from bet ${reviewBet}: one of its runs, an observation of one, or its results report; work reports, ticket states and other reports are progress, not evidence`);
  }
}

function scopeFor(state: State, entity: 'node' | 'bet' | 'deliverable', id: ID): Scope {
  const nodes = new Map(state.nodes.map(n => [n.id, n]));
  if (entity === 'node') return { rootId: rootOf(nodes, id) ?? undefined, nodeId: id };
  if (entity === 'bet') return { rootId: state.bets.find(b => b.id === id)?.rootId, betId: id };
  const d = state.deliverables.find(x => x.id === id);
  return { rootId: state.bets.find(b => b.id === d?.betId)?.rootId, betId: d?.betId, deliverableId: id };
}
const tidy = (s: Scope): Scope => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) as Scope;

type EntityKind = 'node' | 'bet' | 'deliverable';
const listOf = (s: State, k: EntityKind): { id: ID }[] => (k === 'node' ? s.nodes : k === 'bet' ? s.bets : s.deliverables);

export function reduce(state: State, request: ApplyRequest, meta: ApplyMeta): { state: State; result: ApplyResult } {
  const parsed = ApplyRequestSchema.safeParse(request);
  if (!parsed.success) invalid('request does not match the contract', parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`));
  const req = parsed.data;
  canonical(req); // rejects non-finite numbers before anything is stored
  const actor = req.actor;
  const mutatesCanonical = req.commands.some(c => TREE_ONLY.has(c.type));
  if (mutatesCanonical && actor.role !== 'tree-manager') throw new OrgError('forbidden', `only the tree manager may change canonical entities, add derived entries or ack (actor role: ${actor.role})`);
  if (mutatesCanonical && req.expectedRevision === undefined) invalid('expectedRevision is required when changing canonical entities');
  if (req.expectedRevision !== undefined && req.expectedRevision !== state.revision)
    throw new OrgError('stale', `state is at revision ${state.revision}, request expected ${req.expectedRevision}; reload, keep the new reports, rebase and retry`);

  const next: State = clone(state);
  const before = index(state);
  let seq = state.entries.reduce((m, e) => Math.max(m, e.seq), 0);
  const batchFirstSeq = seq + 1; // a new bet's startSeq: the first entry this batch writes, wherever bet.put sits
  const entryIds: ID[] = [];
  let appended = false;
  const usedIds = new Set<ID>(state.entries.map(e => e.id));
  const newId = (prefix: string): ID => {
    const id = meta.newId(prefix);
    if (usedIds.has(id)) invalid(`id generator produced a duplicate id ${id}`);
    usedIds.add(id);
    return id;
  };
  const addEntry = (scope: Scope, data: EntryData): ID => {
    const id = newId('E');
    seq += 1;
    next.entries.push({ id, seq, at: meta.at, scope: tidy(scope), actor: actor.sessionId, data });
    entryIds.push(id);
    appended = true;
    return id;
  };
  const ackedInBatch = new Set<ID>();
  const editedBets = new Set<ID>(); // bets with a bet.put / deliverable.put earlier in this batch
  // Net diff bookkeeping: one change entry per touched entity, from the state before the batch to the final state.
  const touched: { entity: EntityKind; id: ID; reasons: string[]; sourceIds: ID[] }[] = [];
  const touch = (entity: EntityKind, id: ID, reason: string, sourceIds: ID[]) => {
    let t = touched.find(x => x.entity === entity && x.id === id);
    if (!t) touched.push((t = { entity, id, reasons: [], sourceIds: [] }));
    if (!t.reasons.includes(reason)) t.reasons.push(reason);
    for (const s of sourceIds) if (!t.sourceIds.includes(s)) t.sourceIds.push(s);
  };
  const newBets = new Set<ID>();
  const deduped: ID[] = [];
  const labels: Record<string, ID> = {};
  const resolveLabels = <T>(v: T): T => {
    if (typeof v === 'string') return (Object.hasOwn(labels, v) ? labels[v] : v) as T;
    if (Array.isArray(v)) return v.map(resolveLabels) as T;
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'as' ? x : resolveLabels(x)])) as T;
    return v;
  };
  const label = (as: string | undefined, id: ID) => {
    if (!as) return;
    if (Object.hasOwn(labels, as)) invalid(`batch label ${as} is used twice`);
    labels[as] = id;
  };

  for (const raw of req.commands) {
    const cmd = resolveLabels(raw);
    const ix = index(next);
    switch (cmd.type) {
      case 'submit': {
        checkSubmitScope(ix, actor, cmd.scope, cmd.payload);
        const dup = findDuplicate(next, cmd.payload, cmd.dedupeKey);
        if (dup) {
          entryIds.push(dup);
          deduped.push(dup);
          break;
        }
        addEntry(cmd.scope, { kind: 'report', from: actor, payload: cmd.payload, ...(cmd.dedupeKey ? { dedupeKey: cmd.dedupeKey } : {}) });
        break;
      }
      case 'node.put': {
        const v = cmd.value;
        const old = ix.nodes.get(v.id);
        if (old) {
          const oldRoot = rootOf(ix.nodes, old.id);
          if (old.parentId === null && v.parentId !== null) invalid(`node ${v.id} is a root; a root cannot be moved under another node`);
          if (old.parentId !== null && v.parentId === null) invalid(`node ${v.id} cannot become a new root; roots stay stable (retire it or move it within its root)`);
          if (v.parentId !== null && oldRoot !== null) {
            const nodesAfter = new Map(ix.nodes);
            nodesAfter.set(v.id, v);
            const newRoot = rootOf(nodesAfter, v.id);
            if (newRoot !== null && newRoot !== oldRoot) invalid(`node ${v.id} cannot move to another root (${oldRoot} -> ${newRoot})`);
          }
          next.nodes = next.nodes.map(n => (n.id === v.id ? clone(v) : n));
        } else {
          next.nodes.push(clone(v));
        }
        touch('node', v.id, cmd.reason, cmd.sourceIds);
        break;
      }
      case 'bet.put': {
        const v = clone(cmd.value);
        const old = ix.bets.get(v.id);
        if (v.kind === 'outcome' && (v.phase === 'execute' || v.phase === 'review') && (old?.phase ?? 'explore') === 'explore' && !v.resultsSheetUrl)
          invalid(`bet ${v.id}: an outcome bet moves from explore to ${v.phase} only with its results sheet (resultsSheetUrl, a Claude artifact URL)`);
        if (old) {
          if (old.kind !== v.kind) invalid(`bet ${v.id}: kind is immutable (${old.kind} -> ${v.kind})`);
          if (old.rootId !== v.rootId) invalid(`bet ${v.id}: rootId is immutable`);
          v.startSeq = old.startSeq;
          v.planVersion = old.planVersion; // reducer, not AI, decides the version (settled after the loop)
          next.bets = next.bets.map(b => (b.id === v.id ? v : b));
        } else {
          v.planVersion = 1;
          v.startSeq = batchFirstSeq;
          newBets.add(v.id);
          next.bets.push(v);
        }
        editedBets.add(v.id);
        touch('bet', v.id, cmd.reason, cmd.sourceIds);
        break;
      }
      case 'deliverable.put': {
        const v = cmd.value;
        const old = ix.deliverables.get(v.id);
        if (old && old.betId !== v.betId) invalid(`deliverable ${v.id}: betId is immutable`);
        if (v.status !== 'exploring' && old?.status !== v.status && (!v.linearProject || v.tickets.length === 0))
          invalid(`deliverable ${v.id}: exploring ends when its Linear project is specified and its tickets are made (linearProject and at least one ticket)`);
        if (v.status !== 'exploring' && old?.status !== v.status && !v.title.trim())
          invalid(`deliverable ${v.id}: give it its one-liner title before it leaves exploring`);
        if (old) next.deliverables = next.deliverables.map(d => (d.id === v.id ? clone(v) : d));
        else next.deliverables.push(clone(v));
        editedBets.add(v.betId);
        touch('deliverable', v.id, cmd.reason, cmd.sourceIds);
        break;
      }
      case 'entry.add': {
        const d = cmd.data;
        checkScopeConsistent(ix, cmd.scope);
        if (d.kind === 'artifact_review' && !isEntryKind(ix.entries.get(d.artifactId), 'artifact')) throw new OrgError('not_found', `artifact ${d.artifactId} is not an artifact entry`);
        if (d.kind === 'observation') {
          const run = ix.entries.get(d.runId);
          if (!isEntryKind(run, 'run')) throw new OrgError('not_found', `run ${d.runId} is not a run entry`);
          if (cmd.scope.betId && cmd.scope.betId !== run.data.snapshot.betId) invalid(`observation scoped to bet ${cmd.scope.betId}, but run ${d.runId} belongs to ${run.data.snapshot.betId}`);
        }
        label(cmd.as, addEntry(cmd.scope, clone(d)));
        break;
      }
      case 'run.freeze': {
        const bet = ix.bets.get(cmd.betId);
        if (!bet) throw new OrgError('not_found', `bet ${cmd.betId} does not exist`);
        if (bet.phase === 'closed') invalid(`bet ${cmd.betId} is closed; reopen it (explore/execute/review) before freezing another run`);
        if (editedBets.has(cmd.betId)) invalid(`bet ${cmd.betId}: freeze a run in its own batch, not together with plan edits`);
        if (bet.planVersion !== cmd.expectedPlanVersion)
          throw new OrgError('stale', `bet ${cmd.betId} is at planVersion ${bet.planVersion}, not ${cmd.expectedPlanVersion}: do not reconstruct a run from a newer plan`);
        const snapshot = snapshotRun(next, cmd.betId, cmd.artifactOverrides);
        const runId = addEntry(
          { rootId: bet.rootId, betId: bet.id },
          { kind: 'run', mode: cmd.mode, participant: cmd.participant, context: cmd.context, occurredAt: cmd.occurredAt ?? meta.at, snapshot, ...(cmd.retrospective ? { retrospective: true } : {}) },
        );
        label(cmd.as, runId);
        break;
      }
      case 'ack': {
        const target = ix.entries.get(cmd.reportId);
        if (!isEntryKind(target, 'report')) throw new OrgError('not_found', `ack target ${cmd.reportId} is not a report`);
        const already = next.entries.some(e => e.data.kind === 'ack' && e.data.reportId === cmd.reportId) || ackedInBatch.has(cmd.reportId);
        if (already) invalid(`report ${cmd.reportId} is already acked; submit a new clarifying report instead`);
        ackedInBatch.add(cmd.reportId);
        addEntry(target.scope, { kind: 'ack', reportId: cmd.reportId, disposition: cmd.disposition, summary: cmd.summary });
        break;
      }
    }
  }

  // planVersion: one bump per batch when the bet's material design differs between before and after the batch.
  const finalDeliverables = (betId: ID, s: State) => s.deliverables.filter(d => d.betId === betId).map(d => ({ id: d.id, spec: d.spec, acceptance: d.acceptance, selectedArtifactIds: d.selectedArtifactIds }));
  for (const betId of editedBets) {
    const old = before.bets.get(betId);
    const cur = next.bets.find(b => b.id === betId);
    if (!cur) continue;
    if ((cur.phase === 'execute' || cur.phase === 'review') && (old?.phase ?? 'explore') === 'explore') {
      const untitled = next.deliverables.filter(d => d.betId === betId && !d.title.trim()).map(d => d.id);
      if (untitled.length) invalid(`bet ${betId} leaves explore only when every deliverable has its one-liner title (missing: ${untitled.join(', ')})`);
    }
    if (!old) continue;
    const betMaterial = BET_MATERIAL.some(k => !equal((old as Record<string, unknown>)[k], (cur as Record<string, unknown>)[k]));
    const rowsMaterial = !equal(finalDeliverables(betId, state), finalDeliverables(betId, next));
    if (!betMaterial && !rowsMaterial) continue;
    if (old.phase === 'closed' && cur.phase === 'closed') invalid(`bet ${betId} is closed; reopen it before changing its experiment design (its review history is kept)`);
    next.bets = next.bets.map(b => (b.id === betId ? { ...b, planVersion: old.planVersion + 1 } : b));
    if (rowsMaterial && !betMaterial) {
      const rowSources = touched.filter(t => t.entity === 'deliverable' && next.deliverables.find(d => d.id === t.id)?.betId === betId);
      touch('bet', betId, `planVersion ${old.planVersion + 1}: deliverable design changed (${rowSources.map(t => t.id).join(', ')})`, rowSources.flatMap(t => t.sourceIds));
    }
  }

  // change entries: net diff per touched entity, with every reason and source that touched it.
  const sourceIndex = new Set(next.entries.map(e => e.id));
  for (const t of touched) {
    for (const s of t.sourceIds) if (!sourceIndex.has(s)) throw new OrgError('not_found', `source ${s} is not an entry`);
    const beforeValue = (listOf(state, t.entity) as { id: ID }[]).find(x => x.id === t.id) ?? null;
    const after = (listOf(next, t.entity) as { id: ID }[]).find(x => x.id === t.id);
    if (equal(beforeValue, after)) continue;
    addEntry(scopeFor(next, t.entity, t.id), { kind: 'change', entity: t.entity, entityId: t.id, before: clone(beforeValue), after: clone(after), reason: t.reasons.join('; '), sourceIds: t.sourceIds });
  }

  const errors = validate(next);
  if (errors.length) invalid(`batch rejected: ${errors.length} invariant violation(s)`, errors);
  const extra = { ...(deduped.length ? { deduped } : {}), ...(Object.keys(labels).length ? { labels } : {}) };
  if (!appended) return { state, result: { revision: state.revision, entryIds, ...extra } };
  next.revision = state.revision + 1;
  return { state: next, result: { revision: next.revision, entryIds, ...extra } };
}

export function applyRequest(doc: WorkspaceDoc, request: ApplyRequest, meta: ApplyMeta): { doc: WorkspaceDoc; result: ApplyResult; replayed: boolean } {
  const d = digest(request);
  const receipt = Object.hasOwn(doc.receipts, request.requestId) ? doc.receipts[request.requestId] : undefined;
  if (receipt) {
    if (receipt.digest !== d) throw new OrgError('conflict', `requestId ${request.requestId} was already used for a different payload`);
    const result: ApplyResult = { revision: receipt.revision, entryIds: [...receipt.entryIds] };
    if (receipt.deduped) result.deduped = [...receipt.deduped];
    if (receipt.labels) result.labels = { ...receipt.labels };
    return { doc, result, replayed: true };
  }
  const { state, result } = reduce(doc.state, request, meta);
  const stored: Receipt = { digest: d, revision: result.revision, entryIds: [...result.entryIds] };
  if (result.deduped) stored.deduped = [...result.deduped];
  if (result.labels) stored.labels = { ...result.labels };
  return { doc: { state, receipts: { ...doc.receipts, [request.requestId]: stored } }, result, replayed: false };
}
