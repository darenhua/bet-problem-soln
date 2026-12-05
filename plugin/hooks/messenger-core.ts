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

const CLI_BOOLEAN_FLAGS = ['--force', '--text', '--help'];

/**
 * Whether a Bash command runs `org submit`: a word that is `org` or a path ending in `/org` (quoted or not:
 * bin/org, "/repo/bin/org", pnpm org), then any flags the CLI takes before the command (`--workspace /w`,
 * `--x=v`, a boolean flag), then `submit`. Flags are walked the way the CLI parses them.
 */
export function isOrgSubmitCommand(command: string): boolean {
  // Shell operators separate words even without spaces (`cd /w&&org submit`); a quoted operator only
  // splits a quoted word, which cannot be the CLI anyway.
  const words = splitWords(command.replace(/(&&|\|\||[;|&()\n])/g, ' $1 '));
  for (let i = 0; i < words.length; i++) {
    const w = (words[i] as string).replace(/^\$/, '');
    if (w !== 'org' && !w.endsWith('/org')) continue;
    let j = i + 1;
    while (j < words.length) {
      const f = words[j] as string;
      if (!f.startsWith('--')) break;
      j += f.includes('=') || CLI_BOOLEAN_FLAGS.includes(f) ? 1 : 2;
    }
    if (words[j] === 'submit') return true;
  }
  return false;
}

/** A spool item that replay-first could not commit (the same shape as `org sync`'s `errors[]` items). */
export type SpoolError = { file?: string; requestId?: string; code?: string; message?: string; status?: number; rejected?: string };

/** What `org submit` says about the spool it replayed first (present only when the spool was not empty). */
export type SpoolFacts = { replayed: number; remaining: number; entryIds: string[]; errors: SpoolError[] };

export type SubmitOutput = {
  entryId?: string; revision?: number; replayed?: boolean; deduped?: boolean; spooled: boolean; requestId?: string;
  /** Why it was spooled: "server error <status>: …" when the server answered 5xx, else why it was unreachable. */
  reason?: string;
  spool?: SpoolFacts;
};

function spoolErrorsOf(v: unknown): SpoolError[] {
  return Array.isArray(v) ? v.filter((x): x is SpoolError => typeof x === 'object' && x !== null) : [];
}

function spoolFactsOf(o: Record<string, unknown>): SpoolFacts | undefined {
  if (typeof o.spoolReplayed !== 'number') return undefined;
  return {
    replayed: o.spoolReplayed,
    remaining: typeof o.spoolRemaining === 'number' ? o.spoolRemaining : 0,
    entryIds: Array.isArray(o.spoolEntryIds) ? o.spoolEntryIds.filter((x): x is string => typeof x === 'string') : [],
    errors: spoolErrorsOf(o.spoolErrors),
  };
}

/** JSON objects in a command's output: the whole text and every tail starting at a line that opens with `{`, last first. */
function jsonCandidates(text: string): Record<string, unknown>[] {
  const lines = text.split('\n');
  const candidates = [text.trim()];
  for (let i = lines.length - 1; i >= 0; i--) if ((lines[i] ?? '').startsWith('{')) candidates.push(lines.slice(i).join('\n').trim());
  // A line holding one whole object (the CLI prints its error on one line, maybe followed by other output).
  for (let i = lines.length - 1; i >= 0; i--) if ((lines[i] ?? '').startsWith('{')) candidates.push((lines[i] ?? '').trim());
  const out: Record<string, unknown>[] = [];
  for (const c of candidates) {
    if (!c.startsWith('{')) continue;
    const v = parseJson(c);
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) out.push(v as Record<string, unknown>);
  }
  return out;
}

/**
 * Finds the `org submit` stdout JSON (CONTRACTS.md) in a command's output. The CLI pretty-prints, so
 * the candidates are the whole text and every tail that starts at a line opening with `{`, last first.
 */
export function parseSubmitOutput(text: string): SubmitOutput | null {
  for (const o of jsonCandidates(text)) {
    if (typeof o.spooled !== 'boolean') continue;
    const spool = spoolFactsOf(o);
    return {
      spooled: o.spooled,
      entryId: typeof o.entryId === 'string' ? o.entryId : undefined,
      revision: typeof o.revision === 'number' ? o.revision : undefined,
      replayed: typeof o.replayed === 'boolean' ? o.replayed : undefined,
      deduped: typeof o.deduped === 'boolean' ? o.deduped : undefined,
      requestId: typeof o.requestId === 'string' ? o.requestId : undefined,
      ...(typeof o.reason === 'string' ? { reason: o.reason } : {}),
      ...(spool ? { spool } : {}),
    };
  }
  return null;
}

export type SubmitError = { code?: string; message: string; details: string[]; spool?: SpoolFacts };

/**
 * The CLI's `{ "error": { code, message, details } }` (stderr) in a failed command's output. A submit that
 * replayed the spool first carries its facts as details `spoolReplayed: <n>`, `spoolRemaining: <n>`,
 * `spoolEntryIds: <JSON array>`, `spoolErrors: <JSON array>`.
 */
export function parseSubmitError(text: string): SubmitError | null {
  for (const o of jsonCandidates(text)) {
    const e = o.error;
    if (typeof e === 'string') return { message: e, details: [] };
    if (typeof e !== 'object' || e === null) continue;
    const err = e as { code?: unknown; message?: unknown; details?: unknown };
    const details = Array.isArray(err.details) ? err.details.filter((d): d is string => typeof d === 'string') : [];
    const field = (name: string) => {
      const d = details.find(x => x.startsWith(`${name}: `));
      return d === undefined ? undefined : d.slice(name.length + 2);
    };
    const replayed = field('spoolReplayed');
    const spool: SpoolFacts | undefined = replayed !== undefined && /^\d+$/.test(replayed) ? {
      replayed: Number(replayed),
      remaining: Number(field('spoolRemaining') ?? 0) || 0,
      entryIds: (() => { const v = parseJson(field('spoolEntryIds') ?? ''); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; })(),
      errors: spoolErrorsOf(parseJson(field('spoolErrors') ?? '')),
    } : undefined;
    return {
      ...(typeof err.code === 'string' ? { code: err.code } : {}),
      message: typeof err.message === 'string' ? err.message : JSON.stringify(e),
      details,
      ...(spool ? { spool } : {}),
    };
  }
  return null;
}

/** Spool items replay-first moved to pending/rejected/ (a 5xx item that stopped the replay stays queued). */
export function rejectedSpoolItems(spool: SpoolFacts | undefined): SpoolError[] {
  return (spool?.errors ?? []).filter(e => typeof e.rejected === 'string');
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

/** A Linear project the bound session tracks: a deliverable's project, or its bet's explore project (`deliverableId` null). */
export type TrackedProject = { id: string; name: string; betId: string; deliverableId: string | null };
/** What the bound session tracks: the tickets already linked (deliverable tickets and explore tickets) and the projects to list. */
export type Tracked = { tickets: string[]; projects: TrackedProject[] };

const strOf = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const ticketIdsOf = (v: unknown): string[] =>
  Array.isArray(v) ? v.flatMap(t => { const id = strOf(typeof t === 'object' && t !== null ? (t as { id?: unknown }).id : null); return id ? [id] : []; }) : [];
const projectOf = (v: unknown): { id: string; name: string } | null => {
  if (typeof v !== 'object' || v === null) return null;
  const id = strOf((v as { id?: unknown }).id);
  return id ? { id, name: strOf((v as { name?: unknown }).name) ?? id } : null;
};

/**
 * What the bound session tracks (docs/LINEAR-MCP.md "Discovery"): an execution session bound to a deliverable tracks
 * that deliverable's tickets and Linear project; a session bound only to a bet tracks every deliverable's tickets and
 * project, plus the bet's explore tickets and explore project. Stored tickets stay tracked even when no project lists them.
 */
export function trackedLinks(state: unknown, binding: Binding): Tracked {
  const out: Tracked = { tickets: [], projects: [] };
  if (typeof state !== 'object' || state === null) return out;
  const addTickets = (ids: string[]) => { for (const id of ids) if (!out.tickets.includes(id)) out.tickets.push(id); };
  const addProject = (p: { id: string; name: string } | null, betId: string, deliverableId: string | null) => {
    if (p && !out.projects.some(x => x.id === p.id)) out.projects.push({ ...p, betId, deliverableId });
  };
  const ds = (state as { deliverables?: unknown }).deliverables;
  if (Array.isArray(ds)) for (const d of ds) {
    if (typeof d !== 'object' || d === null) continue;
    const del = d as { id?: unknown; betId?: unknown; tickets?: unknown; linearProject?: unknown };
    const mine = binding.deliverableId ? del.id === binding.deliverableId : binding.betId ? del.betId === binding.betId : false;
    if (!mine) continue;
    addTickets(ticketIdsOf(del.tickets));
    addProject(projectOf(del.linearProject), strOf(del.betId) ?? '', strOf(del.id));
  }
  const bets = (state as { bets?: unknown }).bets;
  if (!binding.deliverableId && binding.betId && Array.isArray(bets)) {
    const bet = bets.find(b => typeof b === 'object' && b !== null && (b as { id?: unknown }).id === binding.betId) as { exploreTickets?: unknown; exploreProject?: unknown } | undefined;
    if (bet) {
      addTickets(ticketIdsOf(bet.exploreTickets));
      addProject(projectOf(bet.exploreProject), binding.betId, null);
    }
  }
  return out;
}

/** Ticket ids linked to the bound session (see trackedLinks). */
export function linkedTickets(state: unknown, binding: Binding): string[] {
  return trackedLinks(state, binding).tickets;
}

/** The dedupe key of the context report that names a ticket found in a tracked project but not linked yet. */
export const discoveredKey = (projectId: string, ticketId: string) => `linear-discovered:${projectId}:${ticketId}`;

/** The context report for a ticket found in a tracked project but not linked: stable text (no status), so the key never conflicts. */
export function discoveredReport(p: TrackedProject, t: { ticketId: string; url: string | null; title: string | null }): { kind: 'context'; text: string; refs: { label: string; uri: string }[] } {
  const where = p.deliverableId ? `deliverable ${p.deliverableId}'s Linear project ${p.id} (${p.name})` : `bet ${p.betId}'s explore project ${p.id} (${p.name})`;
  const link = p.deliverableId ? `add it to ${p.deliverableId}'s tickets with deliverable.put` : `add it to ${p.betId}'s exploreTickets with bet.put`;
  return {
    kind: 'context',
    text: `Linear ticket ${t.ticketId}${t.title ? ` ("${t.title}")` : ''} is in ${where} but not linked yet; ${link}.`,
    refs: [{ label: t.ticketId, uri: t.url ?? '' }].filter(r => r.uri !== ''),
  };
}

// ---- texts the model reads (kept short) ----

/** " <n> older spooled report(s) were persisted first. <k> … rejected …" (empty when there is nothing to say). */
export function spoolFacts(spool: SpoolFacts | undefined): string {
  if (!spool) return '';
  const rejected = rejectedSpoolItems(spool);
  const parts: string[] = [];
  if (spool.replayed > 0) parts.push(` ${spool.replayed} older spooled report(s) were persisted first.`);
  if (rejected.length > 0) {
    const [r] = rejected;
    const why = [r?.code, r?.message].filter(Boolean).join(': ').slice(0, 120);
    parts.push(` ${rejected.length} older spooled report(s) were rejected by the server and moved to pending/rejected/${why ? ` (${why})` : ''}.`);
  }
  return parts.join('');
}

/** A path as one shell word: bare when it has only safe characters, else single-quoted. */
export function sh(p: string): string {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(p) ? p : `'${p.replace(/'/g, `'\\''`)}'`;
}

export const TEXT = {
  readFallback: (ticketId: string) =>
    `Organizer: the mod could not read ${ticketId}'s state itself. Call the Linear get_issue tool for ${ticketId} (include stateHistory) so the organizer records the verified state from that result.`,
  workReport: (ticketId: string, change: string, org: string, ws: string, sid: string) =>
    `Organizer: ${ticketId} changed (${change}); the status is recorded. Now write a short factual work report for your bound deliverable: what actually changed, artifact links/versions, checks run and their results, discoveries, blockers and the next action; keep observed facts apart from suggestions. Submit it as JSON {"kind":"work","ticketIds":["${ticketId}"],"accomplished":"","artifacts":[{"label":"","uri":""}],"checks":[],"discoveries":[],"blockers":[],"suggestedNext":""} written to a file with your Write tool (Claude Code refuses JSON in a Bash heredoc), then run: ${sh(org)} submit <file> --workspace ${sh(ws)} --session ${sid}`,
  report: (role: Role, org: string, ws: string, sid: string) =>
    role === 'execution'
      ? `Organizer: write a short factual work report for your bound deliverable (what actually changed, artifact links/versions, checks and results, discoveries, blockers, next action; facts apart from suggestions) as {"kind":"work","ticketIds":[],"accomplished":"","artifacts":[],"checks":[],"discoveries":[],"blockers":[],"suggestedNext":""}, write it to a file with your Write tool (Claude Code refuses JSON in a Bash heredoc), then run: ${sh(org)} submit <file> --workspace ${sh(ws)} --session ${sid}`
      : `Organizer: write your report with your skills as one Report JSON (kinds: context, bet_proposal, plan_patch, prototype_review, run_request, results, review; see the workspace contracts), save it to a file, then run: ${sh(org)} submit <file> --workspace ${sh(ws)} --session ${sid}`,
  managerSync: (org: string, ws: string) =>
    `Organizer: read the pending reports (${sh(org)} pending --workspace ${sh(ws)}) and the state (${sh(org)} read --workspace ${sh(ws)}), and reconcile them using your skills.`,
  listFailed: (ids: string[]) =>
    `Organizer: the mod could not list the issues of Linear project(s) ${ids.join(', ')}, so tickets made there since the last sync are not discovered; run /org-sync again later.`,
  syncRead: (ids: string[]) =>
    `Organizer: the mod could not read ${ids.join(', ')} itself. Call the Linear get_issue tool for each (include stateHistory) so the organizer records the verified states from those results.`,
  /** One line for a spooled submit: why (unreachable or a server error), and what the replay before it did. */
  spooled: (out: { requestId?: string; reason?: string; spool?: SpoolFacts }) => {
    const why = out.reason?.startsWith('server error')
      ? `the local server answered an error (${out.reason.slice(0, 120)})`
      : 'the local server was unreachable';
    const replayed = out.spool?.replayed ?? 0;
    return `Organizer: ${why}, so the report was spooled${out.requestId ? ` (${out.requestId})` : ''}; run /org-sync once it is up.${spoolFacts(out.spool)}${replayed > 0 ? '' : ' The tree manager was not woken.'}`;
  },
  submitFailed: (what: string, err: string, spool?: SpoolFacts) =>
    `Organizer: could not record ${what} (${err.slice(0, 200)}); run /org-sync to retry.${spoolFacts(spool)}`,
  /** A Bash `org submit` that failed after its spool replay persisted or rejected older reports. */
  bashSubmitFailed: (spool: SpoolFacts) => `Organizer: this submit failed, but its spool replay ran first.${spoolFacts(spool)}`,
  /** A submit that went through, after a replay that rejected older spooled reports. */
  spoolRejected: (spool: SpoolFacts) => `Organizer:${spoolFacts({ ...spool, replayed: 0 })}`,
  pendingWake: (n: number, oldestId: string) =>
    `Organizer: ${n} reports are pending (oldest ${oldestId}). Read pending reports and reconcile using your skills.`,
  noManager: 'Organizer: no tree manager is attached, so nobody was woken; the report waits as pending.',
  wakeRefused: (reason: string) => `Organizer: the tree manager was not woken (${reason.slice(0, 120)}); the report waits as pending.`,
};
