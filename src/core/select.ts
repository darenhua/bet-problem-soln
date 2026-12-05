// Pure selectors + prompt rendering (SPEC §9.1). Owned by the select/UI agent; the names and the
// signatures of selectPending and renderStartPrompt are fixed because the CLI depends on them.
import type { EntryOf, State } from './types';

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

/** Reports with no ack entry, oldest first. */
export function selectPending(state: State): EntryOf<'report'>[] { throw new Error('not implemented'); }

/** A copy-ready role prompt: absolute workspace path, stable IDs, skill names, the /org-attach line, latest handoff. */
export function renderStartPrompt(state: State, input: PromptInput): string { throw new Error('not implemented'); }
