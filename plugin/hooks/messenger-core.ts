// Pure helpers of the organizer-messenger mod: argument parsing, CLI output parsing and the
// compact texts it adds to the model's context. No `$`, no I/O; tested in tests/messenger.test.ts.

export type Role = 'tree-manager' | 'bet-manager' | 'execution' | 'reviewer';
export const ROLES: readonly Role[] = ['tree-manager', 'bet-manager', 'execution', 'reviewer'];
export type Binding = { sessionId: string; role: Role; betId?: string; deliverableId?: string };
/** What the mod keeps per session in $.store (`org-binding:<sessionId>`). */
export type Attached = { workspace: string; org: string; binding: Binding };

export type AttachArgs =
  | { ok: true; role: Role; betId?: string; deliverableId?: string; workspace?: string; org?: string; force: boolean }
  | { ok: false; error: string };

export const ATTACH_USAGE = 'Usage: /org-attach <tree-manager|bet-manager|execution|reviewer> [bet-id] [deliverable-id] [--workspace <dir>] [--org <path to bin/org>] [--force]';

/** Parses `/org-attach` arguments. Values may be quoted with "..." or '...'. */
export function parseAttachArgs(args: string): AttachArgs {
  const words = splitWords(args);
  const pos: string[] = [];
  let workspace: string | undefined;
  let org: string | undefined;
  let force = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i] as string;
    if (w === '--force') force = true;
    else if (w === '--workspace' || w === '--org') {
      const v = words[++i];
      if (v === undefined || v.startsWith('--')) return { ok: false, error: `${w} needs a value. ${ATTACH_USAGE}` };
      if (w === '--workspace') workspace = v;
      else org = v;
    } else if (w.startsWith('--')) return { ok: false, error: `Unknown option ${w}. ${ATTACH_USAGE}` };
    else pos.push(w);
  }
  const role = pos[0];
  if (role === undefined || !(ROLES as readonly string[]).includes(role)) return { ok: false, error: ATTACH_USAGE };
  if (pos.length > 3) return { ok: false, error: ATTACH_USAGE };
  return { ok: true, role: role as Role, betId: pos[1], deliverableId: pos[2], workspace, org, force };
}

export function splitWords(s: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) out.push(m[1] ?? m[2] ?? m[3] ?? '');
  return out;
}

/** `/org-attach --workspace rel` resolves against the session's cwd. */
export function resolvePath(cwd: string, p: string): string {
  if (p.startsWith('/')) return p.replace(/\/+$/, '') || '/';
  const parts = cwd.split('/').filter(Boolean);
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return '/' + parts.join('/');
}

/** The CLI next to the plugin: <repo>/plugin is the plugin root, <repo>/bin/org the CLI. */
export function defaultOrgBin(pluginRoot: string): string {
  return resolvePath(pluginRoot, '../bin/org');
}

/** Whether a Bash command runs `org submit` (bin/org submit, pnpm org submit, a path ending in /org). */
export function isOrgSubmitCommand(command: string): boolean {
  return /(^|[\s;&|(/])org(\s+--?\S+)*\s+submit(\s|$)/.test(command);
}

export type SubmitOutput = { entryId?: string; revision?: number; replayed?: boolean; deduped?: boolean; spooled: boolean; requestId?: string };

/**
 * Finds the `org submit` stdout JSON (CONTRACTS.md) in a command's output. The CLI pretty-prints, so
 * the candidates are the whole text and every tail that starts at a line opening with `{`, last first.
 */
export function parseSubmitOutput(text: string): SubmitOutput | null {
  const lines = text.split('\n')
  const candidates = [text.trim()]
  for (let i = lines.length - 1; i >= 0; i--) if ((lines[i] ?? '').startsWith('{')) candidates.push(lines.slice(i).join('\n').trim())
  for (const c of candidates) {
    if (!c.startsWith('{')) continue
    const v = parseJson(c)
    if (typeof v !== 'object' || v === null || Array.isArray(v)) continue
    const o = v as Record<string, unknown>
    if (typeof o.spooled !== 'boolean') continue
    return {
      spooled: o.spooled,
      entryId: typeof o.entryId === 'string' ? o.entryId : undefined,
      revision: typeof o.revision === 'number' ? o.revision : undefined,
      replayed: typeof o.replayed === 'boolean' ? o.replayed : undefined,
      deduped: typeof o.deduped === 'boolean' ? o.deduped : undefined,
      requestId: typeof o.requestId === 'string' ? o.requestId : undefined,
    }
  }
  return null
}

/** A report kind visible in the command itself (a heredoc or inline JSON); else 'unknown'. Never guessed. */
export function reportKindInCommand(command: string): string {
  const kinds = [...command.matchAll(/"kind"\s*:\s*"([a-z_]+)"/g)].map(m => m[1]);
  const top = kinds.find(k => k !== undefined && REPORT_KINDS.includes(k));
  return top ?? 'unknown';
}
const REPORT_KINDS = ['context', 'bet_proposal', 'plan_patch', 'ticket_state', 'work', 'prototype_review', 'run_request', 'results', 'review'];

/** The wake text, exactly as docs/CONTRACTS.md words it. `scope` is the report's scope (or the binding). */
export function wakeText(entryId: string, scope: { betId?: string; deliverableId?: string }, kind: string): string {
  return `Organizer report ${entryId} persisted (bet ${scope.betId ?? '-'}, deliverable ${scope.deliverableId ?? '-'}, kind ${kind}). Read pending reports and reconcile using your skills.`;
}

/** What the wake names about one persisted report entry. */
export type ReportFacts = { entryId: string; kind: string; betId?: string; deliverableId?: string };

/** A report Entry's id, payload kind and scope (the reporting binding only when the entry has no scope). Null for other entries. */
export function reportFacts(entry: unknown): ReportFacts | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const e = entry as { id?: unknown; scope?: { betId?: unknown; deliverableId?: unknown }; data?: { kind?: unknown; from?: { betId?: unknown; deliverableId?: unknown }; payload?: { kind?: unknown } } };
  if (typeof e.id !== 'string' || e.data?.kind !== 'report') return null;
  const kind = e.data.payload?.kind;
  const s = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  const where = typeof e.scope === 'object' && e.scope !== null ? e.scope : e.data.from;
  const betId = s(where?.betId);
  const deliverableId = s(where?.deliverableId);
  return { entryId: e.id, kind: typeof kind === 'string' && kind ? kind : 'unknown', ...(betId ? { betId } : {}), ...(deliverableId ? { deliverableId } : {}) };
}

/** The report entries of `org read` (State) or `org pending` (Entry[]). */
export function reportEntries(json: unknown): ReportFacts[] {
  const list = Array.isArray(json) ? json : typeof json === 'object' && json !== null ? (json as { entries?: unknown }).entries : undefined;
  if (!Array.isArray(list)) return [];
  const out: ReportFacts[] = [];
  for (const en of list) {
    const f = reportFacts(en);
    if (f) out.push(f);
  }
  return out;
}

/** One wake for the pending reports: the contract text for one, a count for several, null for none. */
export function pendingWakeText(pending: ReportFacts[]): string | null {
  const [first] = pending;
  if (first === undefined) return null;
  return pending.length === 1 ? wakeText(first.entryId, first, first.kind) : TEXT.pendingWake(pending.length, first.entryId);
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Ticket ids linked to the bound session: its deliverable's, or every deliverable of its bet. */
export function linkedTickets(state: unknown, binding: Binding): string[] {
  if (typeof state !== 'object' || state === null) return [];
  const ds = (state as { deliverables?: unknown }).deliverables;
  if (!Array.isArray(ds)) return [];
  const ids: string[] = [];
  for (const d of ds) {
    if (typeof d !== 'object' || d === null) continue;
    const del = d as { id?: unknown; betId?: unknown; tickets?: unknown };
    const mine = binding.deliverableId ? del.id === binding.deliverableId : binding.betId ? del.betId === binding.betId : false;
    if (!mine || !Array.isArray(del.tickets)) continue;
    for (const t of del.tickets) {
      const id = typeof t === 'object' && t !== null ? (t as { id?: unknown }).id : undefined;
      if (typeof id === 'string' && id && !ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

// ---- texts the model reads (kept short) ----

export const TEXT = {
  readFallback: (ticketId: string) =>
    `Organizer: the mod could not read ${ticketId}'s state itself. Call the Linear get_issue tool for ${ticketId} (include stateHistory) so the organizer records the verified state from that result.`,
  workReport: (ticketId: string, change: string, org: string, ws: string, sid: string) =>
    `Organizer: ${ticketId} changed (${change}); the status is recorded. Now write a short factual work report for your bound deliverable: what actually changed, artifact links/versions, checks run and their results, discoveries, blockers and the next action; keep observed facts apart from suggestions. Submit it as JSON {"kind":"work","ticketIds":["${ticketId}"],"accomplished":"","artifacts":[{"label":"","uri":""}],"checks":[],"discoveries":[],"blockers":[],"suggestedNext":""} with: ${org} submit - --workspace ${ws} --session ${sid} <<'EOF' ... EOF`,
  report: (role: Role, org: string, ws: string, sid: string) =>
    role === 'execution'
      ? `Organizer: write a short factual work report for your bound deliverable (what actually changed, artifact links/versions, checks and results, discoveries, blockers, next action; facts apart from suggestions) as {"kind":"work","ticketIds":[],"accomplished":"","artifacts":[],"checks":[],"discoveries":[],"blockers":[],"suggestedNext":""}, then run: ${org} submit - --workspace ${ws} --session ${sid} <<'EOF' ... EOF`
      : `Organizer: write your report with your skills as one Report JSON (kinds: context, bet_proposal, plan_patch, prototype_review, run_request, results, review; see the workspace contracts), save it to a file, then run: ${org} submit <file> --workspace ${ws} --session ${sid}`,
  managerSync: (org: string, ws: string) =>
    `Organizer: read the pending reports (${org} pending --workspace ${ws}) and the state (${org} read --workspace ${ws}), and reconcile them using your skills.`,
  syncRead: (ids: string[]) =>
    `Organizer: the mod could not read ${ids.join(', ')} itself. Call the Linear get_issue tool for each (include stateHistory) so the organizer records the verified states from those results.`,
  spooled: (requestId: string | undefined) =>
    `Organizer: the local server was unreachable, so the report was spooled${requestId ? ` (${requestId})` : ''}; run /org-sync once it is up. The tree manager was not woken.`,
  submitFailed: (what: string, err: string) => `Organizer: could not record ${what} (${err.slice(0, 200)}); run /org-sync to retry.`,
  pendingWake: (n: number, oldestId: string) =>
    `Organizer: ${n} reports are pending (oldest ${oldestId}). Read pending reports and reconcile using your skills.`,
  noManager: 'Organizer: no tree manager is attached, so nobody was woken; the report waits as pending.',
  wakeRefused: (reason: string) => `Organizer: the tree manager was not woken (${reason.slice(0, 120)}); the report waits as pending.`,
};
