// Pure reducer + invariants (SPEC §3, §4.1). No I/O, clocks or randomness: the shell supplies ApplyMeta.
import {
  ApplyRequest as ApplyRequestSchema,
  BET_MATERIAL,
  OrgError,
  type ApplyMeta,
  type ApplyRequest,
  type ApplyResult,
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

/** Entries that may be cited as evidence for a node stage (ticket_state reports never count beyond 'framed'). */
function isStrongEvidence(e: Entry | undefined): boolean {
  if (!e) return false;
  if (e.data.kind === 'report') return e.data.payload.kind !== 'ticket_state';
  return e.data.kind !== 'ack' && e.data.kind !== 'change';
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
    for (const ev of n.evidenceIds) if (!ix.entries.has(ev)) errors.push(`node ${n.id}: evidence ${ev} is not an entry`);
    if (['prototyped', 'supported', 'verified', 'invalidated'].includes(n.stage)) {
      if (n.evidenceIds.length === 0) errors.push(`node ${n.id}: stage ${n.stage} requires evidence ids`);
      else if (n.stage !== 'prototyped' && !n.evidenceIds.some(id => isStrongEvidence(ix.entries.get(id))))
        errors.push(`node ${n.id}: stage ${n.stage} needs evidence other than ticket status (a done ticket is not a result)`);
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
    if (b.review) for (const ev of b.review.evidenceIds) if (!ix.entries.has(ev)) errors.push(`bet ${b.id}: review evidence ${ev} is not an entry`);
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
    for (const a of d.selectedArtifactIds) if (!isEntryKind(ix.entries.get(a), 'artifact')) errors.push(`deliverable ${d.id}: selected artifact ${a} is not an artifact entry`);
    for (const ev of d.readyEvidenceIds) if (!ix.entries.has(ev)) errors.push(`deliverable ${d.id}: ready evidence ${ev} is not an entry`);
    if (d.status === 'ready' && d.readyEvidenceIds.length === 0) errors.push(`deliverable ${d.id}: ready requires readiness evidence`);
    if (d.status === 'ready' && d.readyEvidenceIds.length > 0 && !d.readyEvidenceIds.some(id => isStrongEvidence(ix.entries.get(id))))
      errors.push(`deliverable ${d.id}: ticket status alone is not readiness evidence`);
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

function ticketStateDuplicate(state: State, payload: Extract<Report, { kind: 'ticket_state' }>, dedupeKey: string | undefined): ID | null {
  const reports = state.entries.filter((e): e is EntryOf<'report'> => e.data.kind === 'report');
  if (dedupeKey) {
    const same = reports.find(e => e.data.dedupeKey === dedupeKey);
    if (same) return same.id;
  }
  if (!payload.after.updatedAt) {
    const latest = [...reports].reverse().find(e => e.data.payload.kind === 'ticket_state' && e.data.payload.after.id === payload.after.id);
    if (latest && latest.data.payload.kind === 'ticket_state' && latest.data.payload.after.stateId === payload.after.stateId) return latest.id;
  }
  return null;
}

/** Role-aware scope check for incoming reports (§3: provisional bet IDs from the proposer are allowed). */
function checkSubmitScope(ix: Index, actor: Binding, scope: Scope, payload: Report): void {
  const provisionalBet = payload.kind === 'bet_proposal' ? payload.bet.id : undefined;
  const provisionalDeliverables = new Set(payload.kind === 'bet_proposal' ? payload.deliverables.map(d => d.id) : []);
  const allowedRoles = REPORT_ROLES[payload.kind];
  if (allowedRoles && !allowedRoles.includes(actor.role)) throw new OrgError('forbidden', `${actor.role} may not submit a ${payload.kind} report`);
  if (actor.role !== 'tree-manager') {
    if (actor.betId && scope.betId && scope.betId !== actor.betId) throw new OrgError('forbidden', `session is bound to bet ${actor.betId}, not ${scope.betId}`);
    if (actor.deliverableId && scope.deliverableId && scope.deliverableId !== actor.deliverableId)
      throw new OrgError('forbidden', `session is bound to deliverable ${actor.deliverableId}, not ${scope.deliverableId}`);
  }
  if (scope.betId && !ix.bets.has(scope.betId)) {
    const ownProposal = actor.role === 'bet-manager' && (scope.betId === provisionalBet || scope.betId === actor.betId);
    if (!ownProposal && !(actor.role === 'tree-manager' && scope.betId === provisionalBet)) throw new OrgError('not_found', `bet ${scope.betId} does not exist`);
  }
  if (scope.deliverableId && !ix.deliverables.has(scope.deliverableId) && !provisionalDeliverables.has(scope.deliverableId))
    throw new OrgError('not_found', `deliverable ${scope.deliverableId} does not exist`);
  if (scope.nodeId && !ix.nodes.has(scope.nodeId)) throw new OrgError('not_found', `node ${scope.nodeId} does not exist`);
  if (scope.rootId && !ix.nodes.has(scope.rootId)) throw new OrgError('not_found', `root ${scope.rootId} does not exist`);
  if (payload.kind === 'bet_proposal') {
    if (ix.bets.has(payload.bet.id) && actor.role !== 'tree-manager') invalid(`bet ${payload.bet.id} already exists; propose a plan_patch instead`);
    for (const d of payload.deliverables) if (d.betId !== payload.bet.id) invalid(`proposed deliverable ${d.id} belongs to ${d.betId}, not ${payload.bet.id}`);
  }
  if (payload.kind === 'results' && !isEntryKind(ix.entries.get(payload.runId), 'run')) throw new OrgError('not_found', `run ${payload.runId} does not exist; ask the manager to freeze the run first`);
  if (payload.kind === 'review') {
    for (const r of payload.basedOnRunIds) if (!isEntryKind(ix.entries.get(r), 'run')) throw new OrgError('not_found', `run ${r} does not exist`);
    for (const ev of payload.recommendation.evidenceIds) if (!ix.entries.has(ev)) throw new OrgError('not_found', `evidence ${ev} is not an entry; persist results before reviewing`);
  }
  if (payload.kind === 'results') {
    for (const o of payload.observations) if (o.supersedesId && !isEntryKind(ix.entries.get(o.supersedesId), 'observation')) invalid(`results: supersedesId ${o.supersedesId} is not an observation`);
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

export function reduce(state: State, request: ApplyRequest, meta: ApplyMeta): { state: State; result: ApplyResult } {
  const parsed = ApplyRequestSchema.safeParse(request);
  if (!parsed.success) invalid('request does not match the contract', parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`));
  const req = parsed.data;
  const actor = req.actor;
  const mutatesCanonical = req.commands.some(c => TREE_ONLY.has(c.type));
  if (mutatesCanonical && actor.role !== 'tree-manager') throw new OrgError('forbidden', `only the tree manager may change canonical entities, add derived entries or ack (actor role: ${actor.role})`);
  if (mutatesCanonical && req.expectedRevision === undefined) invalid('expectedRevision is required when changing canonical entities');
  if (req.expectedRevision !== undefined && req.expectedRevision !== state.revision)
    throw new OrgError('stale', `state is at revision ${state.revision}, request expected ${req.expectedRevision}; reload, keep the new reports, rebase and retry`);

  const next: State = clone(state);
  const before = index(state);
  let seq = state.entries.reduce((m, e) => Math.max(m, e.seq), 0);
  const entryIds: ID[] = [];
  let changed = false;
  const usedIds = new Set<ID>(state.entries.map(e => e.id));
  const newId = (prefix: string): ID => {
    const id = meta.newId(prefix);
    if (usedIds.has(id)) invalid(`id generator produced a duplicate id ${id}`);
    usedIds.add(id);
    return id;
  };
  const addEntry = (scope: Scope, data: EntryData, actorId = actor.sessionId): ID => {
    const id = newId('E');
    seq += 1;
    next.entries.push({ id, seq, at: meta.at, scope: tidy(scope), actor: actorId, data });
    entryIds.push(id);
    changed = true;
    return id;
  };
  const ackedInBatch = new Set<ID>();
  const touchedBets = new Map<ID, boolean>(); // betId -> material change seen
  const markMaterial = (betId: ID, material: boolean) => touchedBets.set(betId, (touchedBets.get(betId) ?? false) || material);
  const pendingChanges: { entity: 'node' | 'bet' | 'deliverable'; id: ID; before: unknown; reason: string; sourceIds: ID[] }[] = [];

  for (const cmd of req.commands) {
    const ix = index(next);
    switch (cmd.type) {
      case 'submit': {
        checkSubmitScope(ix, actor, cmd.scope, cmd.payload);
        if (cmd.payload.kind === 'ticket_state') {
          const dup = ticketStateDuplicate(next, cmd.payload, cmd.dedupeKey);
          if (dup) {
            entryIds.push(dup);
            break;
          }
        } else if (cmd.dedupeKey) {
          const dup = next.entries.find(e => e.data.kind === 'report' && e.data.dedupeKey === cmd.dedupeKey);
          if (dup) {
            entryIds.push(dup.id);
            break;
          }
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
          if (v.parentId !== null && oldRoot !== null) {
            const nodesAfter = new Map(ix.nodes);
            nodesAfter.set(v.id, v);
            const newRoot = rootOf(nodesAfter, v.id);
            if (newRoot !== null && newRoot !== oldRoot) invalid(`node ${v.id} cannot move to another root (${oldRoot} -> ${newRoot})`);
          }
          if (equal(old, v)) break;
          next.nodes = next.nodes.map(n => (n.id === v.id ? clone(v) : n));
        } else {
          next.nodes.push(clone(v));
        }
        pendingChanges.push({ entity: 'node', id: v.id, before: old ?? null, reason: cmd.reason, sourceIds: cmd.sourceIds });
        break;
      }
      case 'bet.put': {
        const v = clone(cmd.value);
        const old = ix.bets.get(v.id);
        if (old) {
          if (old.kind !== v.kind) invalid(`bet ${v.id}: kind is immutable (${old.kind} -> ${v.kind})`);
          if (old.rootId !== v.rootId) invalid(`bet ${v.id}: rootId is immutable`);
          v.startSeq = old.startSeq;
          v.planVersion = old.planVersion; // reducer, not AI, decides the version (bumped below)
          if (equal(old, v)) break;
          const material = BET_MATERIAL.some(k => !equal((old as Record<string, unknown>)[k], (v as Record<string, unknown>)[k]));
          markMaterial(v.id, material);
          next.bets = next.bets.map(b => (b.id === v.id ? v : b));
        } else {
          v.planVersion = 1;
          v.startSeq = seq + 1; // the seq of the first entry this batch writes
          markMaterial(v.id, false);
          next.bets.push(v);
        }
        pendingChanges.push({ entity: 'bet', id: v.id, before: old ?? null, reason: cmd.reason, sourceIds: cmd.sourceIds });
        break;
      }
      case 'deliverable.put': {
        const v = cmd.value;
        const old = ix.deliverables.get(v.id);
        if (old) {
          if (old.betId !== v.betId) invalid(`deliverable ${v.id}: betId is immutable`);
          if (equal(old, v)) break;
          const material = !equal(old.spec, v.spec) || !equal(old.selectedArtifactIds, v.selectedArtifactIds) || !equal(old.acceptance, v.acceptance);
          if (material && before.bets.has(v.betId)) markMaterial(v.betId, true);
          next.deliverables = next.deliverables.map(d => (d.id === v.id ? clone(v) : d));
        } else {
          next.deliverables.push(clone(v));
          if (before.bets.has(v.betId)) markMaterial(v.betId, true); // adding a row to an existing bet changes its design
        }
        pendingChanges.push({ entity: 'deliverable', id: v.id, before: old ?? null, reason: cmd.reason, sourceIds: cmd.sourceIds });
        break;
      }
      case 'entry.add': {
        const d = cmd.data;
        if (d.kind === 'artifact_review' && !isEntryKind(ix.entries.get(d.artifactId), 'artifact')) throw new OrgError('not_found', `artifact ${d.artifactId} is not an artifact entry`);
        if (d.kind === 'observation' && !isEntryKind(ix.entries.get(d.runId), 'run')) throw new OrgError('not_found', `run ${d.runId} is not a run entry`);
        addEntry(cmd.scope, clone(d));
        break;
      }
      case 'run.freeze': {
        const bet = ix.bets.get(cmd.betId);
        if (!bet) throw new OrgError('not_found', `bet ${cmd.betId} does not exist`);
        if (touchedBets.get(cmd.betId)) invalid(`bet ${cmd.betId}: freeze a run in its own batch, not together with plan edits`);
        if (bet.planVersion !== cmd.expectedPlanVersion)
          throw new OrgError('stale', `bet ${cmd.betId} is at planVersion ${bet.planVersion}, not ${cmd.expectedPlanVersion}: do not reconstruct a run from a newer plan`);
        const snapshot = snapshotRun(next, cmd.betId, cmd.artifactOverrides);
        addEntry(
          { rootId: bet.rootId, betId: bet.id },
          {
            kind: 'run',
            mode: cmd.mode,
            participant: cmd.participant,
            context: cmd.context,
            occurredAt: cmd.occurredAt ?? meta.at,
            snapshot,
            ...(cmd.retrospective ? { retrospective: true } : {}),
          },
        );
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

  // planVersion: exactly one bump per batch for a bet whose material design changed.
  for (const [betId, material] of touchedBets) {
    if (!material) continue;
    const old = before.bets.get(betId);
    if (!old) continue;
    next.bets = next.bets.map(b => (b.id === betId ? { ...b, planVersion: old.planVersion + 1 } : b));
  }

  // change entries for every actual entity diff, with final values.
  const sourceIndex = new Set(next.entries.map(e => e.id));
  for (const c of pendingChanges) {
    for (const s of c.sourceIds) if (!sourceIndex.has(s)) throw new OrgError('not_found', `source ${s} is not an entry`);
    const list = c.entity === 'node' ? next.nodes : c.entity === 'bet' ? next.bets : next.deliverables;
    const after = (list as { id: ID }[]).find(x => x.id === c.id);
    if (equal(c.before, after)) continue;
    addEntry(scopeFor(next, c.entity, c.id), { kind: 'change', entity: c.entity, entityId: c.id, before: c.before, after: clone(after), reason: c.reason, sourceIds: c.sourceIds });
  }

  const errors = validate(next);
  if (errors.length) invalid(`batch rejected: ${errors.length} invariant violation(s)`, errors);
  if (!changed) return { state, result: { revision: state.revision, entryIds } };
  next.revision = state.revision + 1;
  return { state: next, result: { revision: next.revision, entryIds } };
}

export function applyRequest(doc: WorkspaceDoc, request: ApplyRequest, meta: ApplyMeta): { doc: WorkspaceDoc; result: ApplyResult; replayed: boolean } {
  const d = digest(request);
  const receipt = doc.receipts[request.requestId];
  if (receipt) {
    if (receipt.digest !== d) throw new OrgError('conflict', `requestId ${request.requestId} was already used for a different payload`);
    return { doc, result: { revision: receipt.revision, entryIds: [...receipt.entryIds] }, replayed: true };
  }
  const { state, result } = reduce(doc.state, request, meta);
  return { doc: { state, receipts: { ...doc.receipts, [request.requestId]: { digest: d, revision: result.revision, entryIds: result.entryIds } } }, result, replayed: false };
}
