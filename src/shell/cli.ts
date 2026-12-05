// `org` CLI (docs/CONTRACTS.md "CLI"). Every command prints one JSON value on stdout; errors go to
// stderr as { "error": { code, message, details } } with exit 1. read/pending/prompt read
// workspace.json directly; submit/apply/sync talk to the single-writer server.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { digest } from '../core/reduce';
import { renderStartPrompt, selectPending, type PromptPurpose } from '../core/select';
import { ApplyRequest, Binding, Command, OrgError, Report, Role, Scope, type ApplyResult } from '../core/types';
import {
  ShellError, attach, findBinding, initWorkspace, loadDoc, lockHolder, pidAlive, readServerInfo, recover, resolveWorkspace,
  spoolDelete, spoolList, spoolReject, spoolWrite, toBinding,
} from './json';
import { portFrom, serveForeground } from './server';

export type Io = {
  cwd: string;
  env: Record<string, string | undefined>;
  readStdin: () => Promise<string>;
  out: (text: string) => void;
  err: (text: string) => void;
};

type Args = { positional: string[]; flags: Record<string, string | true>; missing: string[] };

const BOOLEAN_FLAGS = new Set(['force', 'text', 'help']);

/**
 * Flags each command reads, besides the global `--workspace` and `--help`. Anything else is refused
 * (a typo such as `--worksapce` must never fall back to another workspace).
 */
export const COMMAND_FLAGS: Record<string, readonly string[]> = {
  init: [],
  serve: ['port'],
  read: [],
  pending: [],
  prompt: ['purpose', 'node', 'bet', 'deliverable', 'text'],
  attach: ['session', 'force'],
  binding: ['session', 'role'],
  submit: ['session', 'as', 'scope', 'dedupe', 'request-id'],
  apply: ['session', 'as', 'request-id'],
  sync: [],
  recover: ['force'],
};
const GLOBAL_FLAGS = ['workspace', 'help'];

/** Parses argv. A value flag with no value is listed in `missing` (checked after unknown flags). */
export function parseArgs(argv: string[]): Args {
  const positional: string[] = [];
  const flags: Record<string, string | true> = {};
  const missing: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-' || !a.startsWith('--')) {
      positional.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    const name = eq === -1 ? a.slice(2) : a.slice(2, eq);
    if (eq !== -1) flags[name] = a.slice(eq + 1);
    else if (BOOLEAN_FLAGS.has(name)) flags[name] = true;
    else {
      const v = argv[i + 1];
      if (v === undefined) {
        missing.push(name);
        flags[name] = true;
        continue;
      }
      flags[name] = v;
      i++;
    }
  }
  return { positional, flags, missing };
}

/** Refuses a flag the command does not read, then a value flag given without a value. */
export function checkFlags(cmd: string, a: Args): void {
  const allowed = COMMAND_FLAGS[cmd];
  if (!Object.hasOwn(COMMAND_FLAGS, cmd) || !allowed) return; // unknown command: reported by the dispatcher
  for (const name of Object.keys(a.flags)) {
    if (!GLOBAL_FLAGS.includes(name) && !allowed.includes(name)) fail('invalid', `unknown flag --${name} for ${cmd}`);
  }
  for (const name of a.missing) fail('invalid', `--${name} needs a value`);
}

/** This CLI's own bin/org (prompts name it by absolute path; the workspace may be anywhere). */
export const ORG_BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../bin/org');

const str = (v: string | true | undefined): string | undefined => (typeof v === 'string' ? v : undefined);

function fail(code: string, message: string, details: string[] = []): never {
  throw new ShellError(code, message, details);
}

async function readInput(spec: string | undefined, io: Io, what: string): Promise<unknown> {
  if (!spec) fail('invalid', `${what}: give a file path or - for stdin`);
  const text = spec === '-' ? await io.readStdin() : (() => {
    try { return fs.readFileSync(path.resolve(io.cwd, spec), 'utf8'); } catch (e) { return fail('invalid', `cannot read ${spec}: ${(e as Error).message}`); }
  })();
  try {
    return JSON.parse(text);
  } catch (e) {
    return fail('invalid', `${what} is not valid JSON: ${(e as Error).message}`);
  }
}

function zodDetails(err: { issues: { path: (string | number)[]; message: string }[] }): string[] {
  return err.issues.slice(0, 30).map((i) => `${i.path.join('.')}: ${i.message}`);
}

/** --as <role>[:betId[:deliverableId]] --session <sid>, else the binding for --session. */
export function resolveActor(ws: string, flags: Args['flags']): Binding {
  const session = str(flags.session);
  const as = str(flags.as);
  if (as) {
    if (!session) fail('invalid', '--as needs --session <sid>');
    const [role, betId, deliverableId] = as.split(':');
    const parsed = Binding.safeParse({ sessionId: session, role, ...(betId ? { betId } : {}), ...(deliverableId ? { deliverableId } : {}) });
    if (!parsed.success) fail('invalid', `bad --as ${as}`, zodDetails(parsed.error));
    return parsed.data;
  }
  if (!session) fail('unbound', 'attach first: /org-attach (no --session given)');
  const b = findBinding(ws, { session });
  if (!b) fail('unbound', `attach first: /org-attach (session ${session} has no binding in ${ws})`);
  return toBinding(b);
}

// ---------------------------------------------------------------------------------------------
// Talking to the server

type PostOutcome =
  | { kind: 'unreachable'; reason: string }
  | { kind: 'ok'; body: ApplyResult & { replayed: boolean } }
  | { kind: 'error'; status: number; error: { code: string; message: string; details?: string[] } };

export async function postApply(ws: string, request: ApplyRequest, timeoutMs = 15000): Promise<PostOutcome> {
  const info = readServerInfo(ws);
  if (!info) return { kind: 'unreachable', reason: 'no server.json (server not running)' };
  if (!pidAlive(info.pid)) return { kind: 'unreachable', reason: `server pid ${info.pid} is not running` };
  let res: Response;
  try {
    res = await fetch(`http://127.0.0.1:${info.port}/apply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const cause = (e as any)?.cause;
    return { kind: 'unreachable', reason: `${cause?.code ?? (e as Error).name}: ${cause?.message ?? (e as Error).message}` };
  }
  let body: any = null;
  try { body = await res.json(); } catch { /* non-JSON */ }
  if (res.status === 200 && body) return { kind: 'ok', body };
  const error = body?.error && typeof body.error === 'object' ? body.error : { code: `http_${res.status}`, message: `server answered ${res.status}` };
  return { kind: 'error', status: res.status, error };
}

function serverRejected(out: Extract<PostOutcome, { kind: 'error' }>): never {
  throw new ShellError(out.error.code ?? `http_${out.status}`, out.error.message ?? `server answered ${out.status}`, out.error.details ?? []);
}

// ---------------------------------------------------------------------------------------------
// Commands

async function cmdSubmit(ws: string, a: Args, io: Io) {
  const actor = resolveActor(ws, a.flags);
  const raw = await readInput(a.positional[1], io, 'report');
  const payload = Report.safeParse(raw);
  if (!payload.success) fail('invalid', 'report does not match the Report schema', zodDetails(payload.error));
  let scope: Scope;
  const scopeFlag = str(a.flags.scope);
  if (scopeFlag) {
    let s: unknown;
    try { s = JSON.parse(scopeFlag); } catch (e) { fail('invalid', `--scope is not JSON: ${(e as Error).message}`); }
    const parsed = Scope.safeParse(s);
    if (!parsed.success) fail('invalid', 'bad --scope', zodDetails(parsed.error));
    scope = parsed.data;
  } else {
    scope = { ...(actor.betId ? { betId: actor.betId } : {}), ...(actor.deliverableId ? { deliverableId: actor.deliverableId } : {}) };
  }
  const dedupe = str(a.flags.dedupe);
  const idInput: Record<string, unknown> = { sessionId: actor.sessionId, scope, payload: payload.data };
  if (dedupe !== undefined) idInput.dedupe = dedupe;
  const requestId = str(a.flags['request-id']) ?? `submit-${digest(idInput)}`;
  const command: Command = { type: 'submit', scope, payload: payload.data, ...(dedupe !== undefined ? { dedupeKey: dedupe } : {}) };
  const request = ApplyRequest.parse({ actor, requestId, commands: [command] });

  // Spooled reports are older than this one, so they commit first (oldest first): the UI takes the
  // highest-seq report as the latest, and a live report posted ahead of them would show a stale status.
  const hadSpool = spoolList(ws).length > 0;
  const spool = hadSpool ? await cmdSync(ws) : null;
  // What the replay persisted or rejected; never hidden, whatever happens to the live report.
  const spoolFields = (remaining: number) => spool ? {
    spoolReplayed: spool.replayed, spoolRemaining: remaining, spoolEntryIds: spool.entryIds,
    ...(spool.errors.length ? { spoolErrors: spool.errors } : {}),
  } : {};
  /** The same facts as error details (`details` is string[]): `name: value`, arrays as JSON. */
  const spoolDetails = (): string[] => spool ? [
    `spoolReplayed: ${spool.replayed}`, `spoolRemaining: ${spoolList(ws).length}`, `spoolEntryIds: ${JSON.stringify(spool.entryIds)}`,
    ...(spool.errors.length ? [`spoolErrors: ${JSON.stringify(spool.errors)}`] : []),
  ] : [];
  const live = (body: ApplyResult & { replayed: boolean }) => ({
    entryId: body.entryIds[0], revision: body.revision, replayed: body.replayed, spooled: false, requestId,
    deduped: (body.deduped ?? []).includes(body.entryIds[0]),
    ...spoolFields(spool?.remaining ?? 0),
  });

  // This very request was already spooled and has just been replayed: that replay is its result.
  const replayedHere = spool?.results.get(requestId);
  if (replayedHere && digest(replayedHere.request) === digest(request)) return live(replayedHere.body);

  let reason: string;
  if (spool?.stoppedAt !== undefined) {
    // The server could not take the older reports: queue this one behind them rather than ahead.
    reason = spool.stoppedAt;
  } else {
    const out = await postApply(ws, request);
    if (out.kind === 'ok') return live(out.body);
    // A 4xx is a real rejection (spooling would only replay it); a 5xx means the server could not take it.
    // The spooled reports replayed just before it are persisted all the same: the details say so.
    if (out.kind === 'error' && out.status < 500) {
      throw new ShellError(out.error.code ?? `http_${out.status}`, out.error.message ?? `server answered ${out.status}`, [...(out.error.details ?? []), ...spoolDetails()]);
    }
    reason = out.kind === 'error' ? `server error ${out.status}: ${out.error.message}` : out.reason;
  }
  try {
    spoolWrite(ws, request);
  } catch (e) {
    fail('spool_failed', `server unreachable (${reason}) and the report could not be spooled: ${(e as Error).message}. Retry the same command; it is idempotent.`, spoolDetails());
  }
  return { spooled: true, requestId, reason, ...spoolFields(spoolList(ws).length) };
}

async function cmdApply(ws: string, a: Args, io: Io) {
  const actor = resolveActor(ws, a.flags);
  const raw = await readInput(a.positional[1], io, 'batch');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('invalid', 'batch must be a JSON object { expectedRevision?, requestId?, commands }');
  const body = raw as Record<string, unknown>;
  if ('actor' in body) fail('invalid', 'batch must not carry actor; the actor comes from the session binding (--session)');
  const base = { expectedRevision: body.expectedRevision, commands: body.commands };
  const requestId = str(a.flags['request-id']) ?? (typeof body.requestId === 'string' ? body.requestId : `apply-${digest({ sessionId: actor.sessionId, ...base })}`);
  const parsed = ApplyRequest.safeParse({ ...body, actor, requestId });
  if (!parsed.success) fail('invalid', 'batch does not match ApplyRequest', zodDetails(parsed.error));
  const out = await postApply(ws, parsed.data);
  if (out.kind === 'unreachable') fail('server_unavailable', `org apply needs the running server (${out.reason}). Start it with \`org serve\`.`);
  if (out.kind === 'error') serverRejected(out);
  return out.body;
}

type SyncError = { file: string; requestId?: string; code: string; message: string; status?: number; rejected?: string };

/**
 * Replay the spool oldest first. A 200 deletes the file. A 4xx can never succeed, so the file moves to
 * pending/rejected/ (reported in errors[] with `rejected`) and sync goes on; so does an unreadable file.
 * Only an unreachable server or a 5xx stops sync early (`unreachable` names why).
 */
async function cmdSync(ws: string) {
  const items = spoolList(ws);
  let replayed = 0;
  const errors: SyncError[] = [];
  const results = new Map<string, { request: ApplyRequest; body: ApplyResult & { replayed: boolean } }>();
  const entryIds: string[] = [];
  let stoppedAt: string | undefined;
  for (const item of items) {
    if (!item.request) {
      const error = { code: 'invalid', message: `unreadable spool file: ${item.error}` };
      const rejected = spoolReject(ws, item.file, { error });
      errors.push({ file: item.file, ...error, rejected });
      continue;
    }
    const out = await postApply(ws, item.request);
    if (out.kind === 'unreachable') {
      stoppedAt = out.reason;
      break;
    }
    if (out.kind === 'ok') {
      spoolDelete(item.file); // only after the server's 200 (durably persisted or already applied)
      results.set(item.request.requestId, { request: item.request, body: out.body });
      entryIds.push(...out.body.entryIds);
      replayed++;
      continue;
    }
    const base = { file: item.file, requestId: item.request.requestId, code: out.error.code, message: out.error.message, status: out.status };
    if (out.status >= 500) {
      errors.push(base);
      stoppedAt = `server error ${out.status}: ${out.error.message}`;
      break;
    }
    const rejected = spoolReject(ws, item.file, { status: out.status, error: out.error });
    errors.push({ ...base, rejected });
  }
  const remaining = spoolList(ws).length;
  return { replayed, remaining, errors, entryIds, results, ...(stoppedAt !== undefined ? { stoppedAt } : {}) };
}

/** `org sync`'s printed result. */
async function cmdSyncOut(ws: string) {
  const { results: _results, entryIds: _entryIds, stoppedAt, ...rest } = await cmdSync(ws);
  return { ...rest, ...(stoppedAt !== undefined ? { unreachable: stoppedAt } : {}) };
}

function cmdAttach(ws: string, a: Args) {
  const [, role, betId, deliverableId] = a.positional;
  const session = str(a.flags.session);
  if (!role) fail('invalid', 'usage: org attach <role> [betId] [deliverableId] --session <sid> [--force]');
  if (!session) fail('invalid', 'org attach needs --session <sid>');
  const parsed = Binding.safeParse({ sessionId: session, role, ...(betId ? { betId } : {}), ...(deliverableId ? { deliverableId } : {}) });
  if (!parsed.success) fail('invalid', `bad binding (roles: ${Role.options.join(', ')})`, zodDetails(parsed.error));
  return attach(ws, parsed.data, { force: a.flags.force === true });
}

function cmdBinding(ws: string, a: Args) {
  const session = str(a.flags.session);
  const role = str(a.flags.role);
  if (!session && !role) fail('invalid', 'usage: org binding --session <sid> | --role <role>');
  return findBinding(ws, session ? { session } : { role });
}

function cmdPrompt(ws: string, a: Args) {
  const role = a.positional[1];
  const parsedRole = Role.safeParse(role);
  if (!parsedRole.success) fail('invalid', `usage: org prompt <role> (roles: ${Role.options.join(', ')})`);
  const state = loadDoc(ws).state;
  const prompt = renderStartPrompt(state, {
    role: parsedRole.data,
    purpose: str(a.flags.purpose) as PromptPurpose | undefined,
    workspacePath: ws,
    orgBin: ORG_BIN,
    nodeId: str(a.flags.node),
    betId: str(a.flags.bet),
    deliverableId: str(a.flags.deliverable),
  });
  return a.flags.text === true ? { __raw: prompt } : { prompt };
}

function cmdRecover(ws: string, a: Args) {
  const holder = lockHolder(ws);
  if (holder !== null) fail('locked', `the organizer server (pid ${holder}) is running on this workspace; stop it before \`org recover\`.`);
  return recover(ws, { force: a.flags.force === true });
}

const USAGE = `usage: org <command> [--workspace dir]
  init | serve [--port N] | read | pending | prompt <role> [--purpose p] [--node id] [--bet id] [--deliverable id] [--text]
  (--session defaults to $CLAUDE_CODE_SESSION_ID for attach/submit/apply)
  attach <role> [betId] [deliverableId] --session <sid> [--force] | binding --session <sid> | binding --role <role>
  submit <report.json|-> (--session <sid> | --as role[:bet[:deliv]] --session <sid>) [--scope json] [--dedupe key] [--request-id id]
  apply <batch.json|-> --session <sid> | sync | recover [--force]`;

/** Run one CLI invocation. Returns the exit code; never calls process.exit. `serve` resolves once listening. */
export async function runCli(argv: string[], io: Io): Promise<number> {
  try {
    const a = parseArgs(argv);
    const cmd = a.positional[0];
    if (cmd && a.flags.help !== true) {
      if (!Object.hasOwn(COMMAND_FLAGS, cmd)) fail('invalid', `unknown command ${cmd}\n${USAGE}`);
      checkFlags(cmd, a);
    }
    if (!cmd || a.flags.help === true) {
      io.out(USAGE + '\n');
      return cmd ? 0 : 1;
    }
    const ws = resolveWorkspace({ flag: str(a.flags.workspace), env: io.env.ORG_WORKSPACE, cwd: io.cwd });
    // Inside Claude Code every Bash call carries CLAUDE_CODE_SESSION_ID, so a bound session never has to know
    // its own id: submit/apply/attach default --session to it (an explicit --session always wins).
    if (['submit', 'apply', 'attach'].includes(cmd) && a.flags.session === undefined && io.env.CLAUDE_CODE_SESSION_ID)
      a.flags.session = io.env.CLAUDE_CODE_SESSION_ID;
    let result: unknown;
    switch (cmd) {
      case 'init': result = { workspace: initWorkspace(ws).workspace }; break;
      case 'serve':
        await serveForeground({ workspace: ws, port: portFrom(str(a.flags.port), io.env.ORG_PORT) });
        return 0;
      case 'read': result = loadDoc(ws).state; break;
      case 'pending': result = selectPending(loadDoc(ws).state); break;
      case 'prompt': result = cmdPrompt(ws, a); break;
      case 'attach': result = cmdAttach(ws, a); break;
      case 'binding': result = cmdBinding(ws, a); break;
      case 'submit': result = await cmdSubmit(ws, a, io); break;
      case 'apply': result = await cmdApply(ws, a, io); break;
      case 'sync': result = await cmdSyncOut(ws); break;
      case 'recover': result = cmdRecover(ws, a); break;
      default: fail('invalid', `unknown command ${cmd}\n${USAGE}`);
    }
    if (result && typeof result === 'object' && '__raw' in (result as any)) io.out(String((result as any).__raw) + '\n');
    else io.out(JSON.stringify(result ?? null, null, 2) + '\n');
    return 0;
  } catch (e) {
    const err = e instanceof ShellError || e instanceof OrgError
      ? { code: e.code, message: e.message, details: e.details }
      : { code: 'internal', message: (e as Error)?.message ?? String(e), details: [] as string[] };
    io.err(JSON.stringify({ error: err }) + '\n');
    return 1;
  }
}

async function readAllStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const argv = process.argv.slice(2);
  runCli(argv, {
    cwd: process.cwd(),
    env: process.env,
    readStdin: readAllStdin,
    out: (t) => process.stdout.write(t),
    err: (t) => process.stderr.write(t),
  }).then((code) => {
    if (argv[0] === 'serve' && code === 0) return; // keep running until SIGINT/SIGTERM
    process.exitCode = code;
    // Flush stdout before exiting so piped JSON is never truncated.
    process.stdout.write('', () => process.exit(code));
  });
}
