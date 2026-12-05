// Shared contract (SPEC.md §3, §4). One source of truth for core, shell, UI and mod adapter.
// Runtime schemas are Zod; TypeScript types are inferred from them so the two cannot drift.
import { z } from 'zod';

export const ID = z.string().min(1);
export type ID = z.infer<typeof ID>;
export const ISO = z.string().min(1);
export type ISO = z.infer<typeof ISO>;

export const ArtifactRef = z.object({ label: z.string(), uri: z.string(), version: z.string().optional() }).strict();
export type ArtifactRef = z.infer<typeof ArtifactRef>;

export const NodeKind = z.enum(['goal', 'subproblem', 'flow', 'system', 'component']);
export type NodeKind = z.infer<typeof NodeKind>;
export const Stage = z.enum(['open', 'framed', 'prototyped', 'supported', 'verified', 'invalidated', 'retired']);
export type Stage = z.infer<typeof Stage>;

export const ProblemNode = z.object({
  id: ID,
  parentId: ID.nullable(),
  kind: NodeKind,
  title: z.string().min(1),
  problem: z.string(),
  rationale: z.string(),
  context: z.string(),
  candidateSolution: z.string(),
  dependsOnIds: z.array(ID),
  criterion: z.string(),
  verificationScope: z.string(),
  stage: Stage,
  evidenceIds: z.array(ID),
}).strict();
export type ProblemNode = z.infer<typeof ProblemNode>;

export const Question = z.object({ id: ID, text: z.string() }).strict();
export type Question = z.infer<typeof Question>;
export const Metric = z.object({ id: ID, name: z.string(), unit: z.string(), method: z.string(), criterion: z.string() }).strict();
export type Metric = z.infer<typeof Metric>;
export const Protocol = z.object({
  task: z.string(),
  baseline: z.string(),
  successCriterion: z.string(),
  questions: z.array(Question),
  metrics: z.array(Metric),
}).strict();
export type Protocol = z.infer<typeof Protocol>;

export const Verdict = z.enum(['supported', 'rejected', 'inconclusive']);
export const Review = z.object({
  verdict: Verdict,
  summary: z.string(),
  limitations: z.string(),
  evidenceIds: z.array(ID),
  nextBetContext: z.string(),
}).strict();
export type Review = z.infer<typeof Review>;

export const BetPhase = z.enum(['explore', 'execute', 'review', 'closed']);
export type BetPhase = z.infer<typeof BetPhase>;

/** The Linear initiative that represents one bet (concurrent bets each have their own). Linear MCP save_initiative / get_initiative. */
export const LinearInitiativeRef = z.object({ id: z.string().min(1), url: z.string(), name: z.string() }).strict();
export type LinearInitiativeRef = z.infer<typeof LinearInitiativeRef>;
/** The Linear project that holds one deliverable's tickets (id such as P-DRE-1, from the Linear MCP). */
export const LinearProjectRef = z.object({ id: z.string().min(1), url: z.string(), name: z.string() }).strict();
export type LinearProjectRef = z.infer<typeof LinearProjectRef>;
export const TicketRef = z.object({ id: z.string().min(1), url: z.string(), title: z.string(), nodeIds: z.array(ID) }).strict();
export type TicketRef = z.infer<typeof TicketRef>;

const betBase = {
  id: ID,
  rootId: ID,
  targetNodeId: ID,
  scopeNodeIds: z.array(ID),
  title: z.string().min(1),
  hypothesis: z.string(),
  protocol: Protocol,
  dueAt: ISO.nullable(),
  phase: BetPhase,
  planVersion: z.number().int().min(1),
  startSeq: z.number().int().min(0),
  nextAction: z.string(),
  review: Review.nullable(),
  /** The Linear initiative that represents this bet; its deliverables' projects belong to it. Null until linked. */
  linearInitiative: LinearInitiativeRef.nullable().default(null),
  /** The bet's explore project inside its initiative ("<bet title> · explore"): Linear puts only projects under an initiative. */
  exploreProject: LinearProjectRef.nullable().default(null),
  /** Explore-phase tickets (prototypes, questions to answer) in the explore project. */
  exploreTickets: z.array(TicketRef).default([]),
  /** The bet's results sheet, a Claude artifact URL: what to collect from real people. Required for an outcome bet to leave explore. */
  resultsSheetUrl: z.string().nullable().default(null),
};
export const OutcomeBet = z.object({ ...betBase, kind: z.literal('outcome'), outcome: z.string() }).strict();
export const OutputBet = z.object({ ...betBase, kind: z.literal('output'), outputGoal: z.string(), supportsDeliverableId: ID.nullable() }).strict();
export const Bet = z.discriminatedUnion('kind', [OutcomeBet, OutputBet]);
export type Bet = z.infer<typeof Bet>;

/** Fields a plan_patch / bet.put may change on an existing bet. Identity, kind, root, versioning and startSeq are server-owned. */
export const BET_EDITABLE = ['title', 'hypothesis', 'protocol', 'dueAt', 'targetNodeId', 'scopeNodeIds', 'phase', 'nextAction', 'review', 'outcome', 'outputGoal', 'supportsDeliverableId', 'linearInitiative', 'exploreProject', 'exploreTickets', 'resultsSheetUrl'] as const;
export const BetPatch = z.object({
  title: betBase.title,
  hypothesis: betBase.hypothesis,
  protocol: Protocol,
  dueAt: ISO.nullable(),
  targetNodeId: ID,
  scopeNodeIds: z.array(ID),
  phase: BetPhase,
  nextAction: z.string(),
  outcome: z.string(),
  outputGoal: z.string(),
  supportsDeliverableId: ID.nullable(),
  linearInitiative: LinearInitiativeRef.nullable(),
  exploreProject: LinearProjectRef.nullable(),
  exploreTickets: z.array(TicketRef),
  resultsSheetUrl: z.string().nullable(),
}).partial().strict();
export type BetPatch = z.infer<typeof BetPatch>;
/** Changes to these bet fields are a material experiment-design change and bump planVersion (§4.1). */
export const BET_MATERIAL = ['hypothesis', 'protocol', 'targetNodeId', 'scopeNodeIds', 'outcome', 'outputGoal', 'supportsDeliverableId'] as const;

export const Spec = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('person'), audience: z.string(), candidate: z.string(), outreach: z.string(), sessionTime: ISO.nullable() }).strict(),
  z.object({ kind: z.literal('communication'), understand: z.string(), feel: z.string(), story: z.string(), format: z.string() }).strict(),
  z.object({ kind: z.literal('flow'), steps: z.array(z.string()), solutions: z.array(z.object({ nodeId: ID, approach: z.string() }).strict()) }).strict(),
  z.object({ kind: z.literal('cta'), ask: z.string(), behaviorToObserve: z.string() }).strict(),
  z.object({ kind: z.literal('artifact'), desiredOutput: z.string(), approach: z.string(), format: z.string() }).strict(),
]);
export type Spec = z.infer<typeof Spec>;
export type SpecKind = Spec['kind'];

/**
 * exploring: a one-liner being shaped. implementing: its Linear project is specified and its tickets exist (the
 * reducer refuses the move without both). ready: strong readiness evidence. Old data's 'specified' reads as implementing.
 */
export const DeliverableStatus = z.preprocess((v) => (v === 'specified' ? 'implementing' : v), z.enum(['exploring', 'implementing', 'ready']));
export type DeliverableStatus = z.infer<typeof DeliverableStatus>;
export const Deliverable = z.object({
  id: ID,
  betId: ID,
  /** The one-liner: what this deliverable must give the experiment. Starts vague, sharpened by exploration. */
  title: z.string().default(''),
  /** The Linear project holding this deliverable's tickets; null while exploring. */
  linearProject: LinearProjectRef.nullable().default(null),
  spec: Spec,
  acceptance: z.array(z.string()),
  status: DeliverableStatus,
  tickets: z.array(TicketRef),
  selectedArtifactIds: z.array(ID),
  readyEvidenceIds: z.array(ID),
}).strict();
export type Deliverable = z.infer<typeof Deliverable>;

export const Scope = z.object({ rootId: ID.optional(), nodeId: ID.optional(), betId: ID.optional(), deliverableId: ID.optional() }).strict();
export type Scope = z.infer<typeof Scope>;
export const Role = z.enum(['tree-manager', 'bet-manager', 'execution', 'reviewer']);
export type Role = z.infer<typeof Role>;
export const Binding = z.object({
  sessionId: z.string().min(1),
  role: Role,
  betId: ID.optional(),
  deliverableId: ID.optional(),
}).strict();
export type Binding = z.infer<typeof Binding>;

export const RunSnapshot = z.object({
  betId: ID,
  planVersion: z.number().int(),
  hypothesis: z.string(),
  claim: z.string(),
  protocol: Protocol,
  targetNodeId: ID,
  scopeNodeIds: z.array(ID),
  deliverables: z.array(z.object({ id: ID, spec: Spec, artifactIds: z.array(ID), acceptance: z.array(z.string()) }).strict()),
}).strict();
export type RunSnapshot = z.infer<typeof RunSnapshot>;

export const Observation = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('outcome'), text: z.string(), taskSuccess: z.boolean().nullable() }).strict(),
  z.object({ kind: z.literal('output_check'), text: z.string(), passed: z.boolean().nullable() }).strict(),
  z.object({ kind: z.literal('metric'), metricId: ID, value: z.number().nullable(), baselineValue: z.number().nullable(), note: z.string() }).strict(),
  z.object({ kind: z.literal('bug'), text: z.string(), reproduction: z.string(), consequence: z.string() }).strict(),
  z.object({ kind: z.literal('wow'), text: z.string(), observedBehavior: z.string() }).strict(),
  z.object({ kind: z.literal('question'), questionId: ID, answer: z.string().nullable() }).strict(),
  z.object({ kind: z.literal('cta'), response: z.enum(['accepted', 'declined', 'deferred', 'completed', 'unknown']), text: z.string() }).strict(),
  z.object({ kind: z.literal('other'), text: z.string() }).strict(),
]);
export type Observation = z.infer<typeof Observation>;

export const TicketStateType = z.enum(['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled', 'duplicate', 'unknown']);
export type TicketStateType = z.infer<typeof TicketStateType>;
export const TicketState = z.object({
  id: z.string().min(1),
  stateId: z.string(),
  name: z.string(),
  type: TicketStateType,
  updatedAt: ISO.nullable(),
}).strict();
export type TicketState = z.infer<typeof TicketState>;

export const Provenance = z.enum(['observed', 'participant_said', 'measured', 'self_review', 'reported', 'unknown']);
export type Provenance = z.infer<typeof Provenance>;

const ArtifactOverrides = z.array(z.object({ deliverableId: ID, artifactIds: z.array(ID) }).strict());
export const ResultObservation = z.object({
  value: Observation,
  provenance: Provenance,
  sourceExcerpt: z.string(),
  refs: z.array(ArtifactRef),
  supersedesId: ID.optional(),
}).strict();

export const Report = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('context'), text: z.string().min(1), refs: z.array(ArtifactRef) }).strict(),
  z.object({ kind: z.literal('bet_proposal'), bet: Bet, deliverables: z.array(Deliverable), reason: z.string() }).strict(),
  z.object({ kind: z.literal('plan_patch'), basePlanVersion: z.number().int(), patch: BetPatch, deliverables: z.array(Deliverable), reason: z.string(), refs: z.array(ArtifactRef) }).strict(),
  z.object({ kind: z.literal('ticket_state'), before: TicketState.nullable(), after: TicketState }).strict(),
  z.object({
    kind: z.literal('work'), ticketIds: z.array(z.string()), accomplished: z.string(), artifacts: z.array(ArtifactRef),
    checks: z.array(z.string()), discoveries: z.array(z.string()), blockers: z.array(z.string()), suggestedNext: z.string(),
  }).strict(),
  z.object({
    kind: z.literal('prototype_review'), label: z.string(), approach: z.string(), refs: z.array(ArtifactRef), supersedesId: ID.optional(),
    observations: z.string(), decision: z.enum(['revise', 'accept', 'discard']), nextChange: z.string(),
  }).strict(),
  z.object({
    kind: z.literal('run_request'), mode: z.enum(['external', 'internal']), participant: z.string(), context: z.string(),
    artifactOverrides: ArtifactOverrides.optional(), expectedPlanVersion: z.number().int(), occurredAt: ISO.optional(),
  }).strict(),
  z.object({ kind: z.literal('results'), runId: ID, rawNotes: z.string(), observations: z.array(ResultObservation) }).strict(),
  z.object({ kind: z.literal('review'), recommendation: Review, basedOnRunIds: z.array(ID) }).strict(),
]);
export type Report = z.infer<typeof Report>;
export type ReportKind = Report['kind'];

export const ArtifactEntryData = z.object({ kind: z.literal('artifact'), label: z.string(), approach: z.string(), refs: z.array(ArtifactRef), supersedesId: ID.optional() }).strict();
export const ArtifactReviewEntryData = z.object({ kind: z.literal('artifact_review'), artifactId: ID, observations: z.string(), decision: z.enum(['revise', 'accept', 'discard']), nextChange: z.string() }).strict();
export const ObservationEntryData = z.object({ kind: z.literal('observation'), runId: ID, value: Observation, provenance: Provenance, sourceExcerpt: z.string(), refs: z.array(ArtifactRef), supersedesId: ID.optional() }).strict();
export const AckDisposition = z.enum(['applied', 'recorded', 'needs_followup']);

export const EntryData = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('report'), from: Binding, payload: Report, dedupeKey: z.string().optional() }).strict(),
  ArtifactEntryData,
  ArtifactReviewEntryData,
  z.object({ kind: z.literal('run'), mode: z.enum(['external', 'internal']), participant: z.string(), context: z.string(), occurredAt: ISO, snapshot: RunSnapshot, retrospective: z.boolean().optional() }).strict(),
  ObservationEntryData,
  z.object({ kind: z.literal('change'), entity: z.enum(['node', 'bet', 'deliverable']), entityId: ID, before: z.unknown(), after: z.unknown(), reason: z.string(), sourceIds: z.array(ID) }).strict(),
  z.object({ kind: z.literal('ack'), reportId: ID, disposition: AckDisposition, summary: z.string() }).strict(),
]);
export type EntryData = z.infer<typeof EntryData>;
export type EntryKind = EntryData['kind'];

export const Entry = z.object({
  id: ID,
  seq: z.number().int().min(1),
  at: ISO,
  scope: Scope,
  actor: z.string(),
  data: EntryData,
}).strict();
export type Entry = z.infer<typeof Entry>;
export type EntryOf<K extends EntryKind> = Entry & { data: Extract<EntryData, { kind: K }> };

export const State = z.object({
  schemaVersion: z.literal(1),
  revision: z.number().int().min(0),
  nodes: z.array(ProblemNode),
  bets: z.array(Bet),
  deliverables: z.array(Deliverable),
  entries: z.array(Entry),
}).strict();
export type State = z.infer<typeof State>;

// ---- Commands (§4.1) ----
/**
 * `as: "$name"` on entry.add / run.freeze names the entry it creates; any later string in the same batch that is
 * exactly "$name" (an artifactId, evidenceIds item, sourceIds item, runId, selectedArtifactIds item…) is replaced by
 * the server-assigned id. Lets one manager batch materialize an artifact and cite it (SPEC §3.2).
 */
export const BatchLabel = z.string().regex(/^\$[A-Za-z0-9_-]{1,40}$/, 'a batch label looks like $name');
const reasonSources = { reason: z.string().min(1), sourceIds: z.array(ID) };
export const Command = z.discriminatedUnion('type', [
  z.object({ type: z.literal('submit'), scope: Scope, payload: Report, dedupeKey: z.string().optional() }).strict(),
  z.object({ type: z.literal('node.put'), value: ProblemNode, ...reasonSources }).strict(),
  z.object({ type: z.literal('bet.put'), value: Bet, ...reasonSources }).strict(),
  z.object({ type: z.literal('deliverable.put'), value: Deliverable, ...reasonSources }).strict(),
  z.object({ type: z.literal('entry.add'), scope: Scope, data: z.discriminatedUnion('kind', [ArtifactEntryData, ArtifactReviewEntryData, ObservationEntryData]), as: BatchLabel.optional() }).strict(),
  z.object({
    type: z.literal('run.freeze'), betId: ID, expectedPlanVersion: z.number().int(), mode: z.enum(['external', 'internal']), participant: z.string(), context: z.string(),
    occurredAt: ISO.optional(), artifactOverrides: ArtifactOverrides.optional(), retrospective: z.boolean().optional(), as: BatchLabel.optional(),
  }).strict(),
  z.object({ type: z.literal('ack'), reportId: ID, disposition: AckDisposition, summary: z.string().min(1) }).strict(),
]);
export type Command = z.infer<typeof Command>;
export type CommandType = Command['type'];

export const ApplyRequest = z.object({
  actor: Binding,
  expectedRevision: z.number().int().min(0).optional(),
  requestId: z.string().min(1),
  commands: z.array(Command).min(1),
}).strict();
export type ApplyRequest = z.infer<typeof ApplyRequest>;

/** entryIds: one id per created entry, plus the existing id for each deduplicated submit; deduped lists the latter;
 * labels maps each `as` label to the id it received. */
export type ApplyResult = { revision: number; entryIds: ID[]; deduped?: ID[]; labels?: Record<string, ID> };

/** Operational idempotency receipt (§4.1): not a domain entity. */
/** `deduped` and `labels` are stored only when the first apply returned them, so a replay returns the same ApplyResult;
 * receipts written before they existed stay valid. */
export const Receipt = z.object({
  digest: z.string(),
  revision: z.number().int(),
  entryIds: z.array(ID),
  deduped: z.array(ID).optional(),
  labels: z.record(z.string(), ID).optional(),
}).strict();
export type Receipt = z.infer<typeof Receipt>;
/** The persisted JSON envelope of .organizer/workspace.json. */
export const WorkspaceDoc = z.object({ state: State, receipts: z.record(z.string(), Receipt) }).strict();
export type WorkspaceDoc = z.infer<typeof WorkspaceDoc>;

/** Supplied by the shell; the core never reads a clock or generates randomness itself. */
export type ApplyMeta = { at: ISO; newId: (prefix: string) => ID };

export const emptyState = (): State => ({ schemaVersion: 1, revision: 0, nodes: [], bets: [], deliverables: [], entries: [] });
export const emptyDoc = (): WorkspaceDoc => ({ state: emptyState(), receipts: {} });

/** Errors the core raises; the shell maps `code` to HTTP status / CLI exit. Rejection never changes state. */
export class OrgError extends Error {
  constructor(public code: 'invalid' | 'forbidden' | 'stale' | 'conflict' | 'not_found', message: string, public details: string[] = []) {
    super(message);
    this.name = 'OrgError';
  }
}
