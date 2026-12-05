// Pure reducer + invariants (SPEC §4.1). OWNED BY THE PARENT AGENT. Signatures are fixed; bodies land shortly.
import type { ApplyMeta, ApplyRequest, ApplyResult, RunSnapshot, State, WorkspaceDoc } from './types';

/** All invariant violations of a whole state (empty = valid). */
export function validate(state: State): string[] { throw new Error('not implemented'); }

/** Apply one request atomically. Throws OrgError (invalid|forbidden|stale|conflict|not_found) and never mutates `state`. */
export function reduce(state: State, request: ApplyRequest, meta: ApplyMeta): { state: State; result: ApplyResult } { throw new Error('not implemented'); }

/** reduce() plus idempotency receipts: same requestId + same payload digest returns the stored result (replayed: true); same requestId + different digest throws OrgError('conflict'). */
export function applyRequest(doc: WorkspaceDoc, request: ApplyRequest, meta: ApplyMeta): { doc: WorkspaceDoc; result: ApplyResult; replayed: boolean } { throw new Error('not implemented'); }

/** Pure snapshot of a bet's current canonical plan for run.freeze. */
export function snapshotRun(state: State, betId: string, artifactOverrides?: { deliverableId: string; artifactIds: string[] }[]): RunSnapshot { throw new Error('not implemented'); }

/** Stable digest of a JSON value (canonical key order). Pure; no node:crypto so the UI can import core. */
export function digest(value: unknown): string { throw new Error('not implemented'); }
