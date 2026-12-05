// Imperative shell: files under .organizer/ (docs/CONTRACTS.md "Workspace location", SPEC §4.2).
// Only the server writes workspace.json; every write is temp file + fsync + rename, with a
// last-known-good .bak copied just before the rename. Invalid JSON is never "fixed" silently:
// load throws naming the .bak, and `org recover` restores it only when asked.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { ApplyRequest, Binding, WorkspaceDoc, emptyDoc } from '../core/types';

export const FILE_MODE = 0o600;
export const DIR_MODE = 0o700;

/** Shell-level error with a stable code; the CLI prints it as { error: { code, message, details } }. */
export class ShellError extends Error {
  constructor(public code: string, message: string, public details: string[] = []) {
    super(message);
    this.name = 'ShellError';
  }
}

export type Paths = {
  workspace: string;
  dir: string;
  doc: string;
  bak: string;
  bindings: string;
  server: string;
  lock: string;
  pending: string;
};

export function paths(workspace: string): Paths {
  const ws = path.resolve(workspace);
  const dir = path.join(ws, '.organizer');
  return {
    workspace: ws,
    dir,
    doc: path.join(dir, 'workspace.json'),
    bak: path.join(dir, 'workspace.json.bak'),
    bindings: path.join(dir, 'bindings.json'),
    server: path.join(dir, 'server.json'),
    lock: path.join(dir, 'server.lock'),
    pending: path.join(dir, 'pending'),
  };
}

/** --workspace, then ORG_WORKSPACE, then nearest ancestor of cwd holding .organizer/, then cwd. */
export function resolveWorkspace(opts: { flag?: string; env?: string; cwd: string }): string {
  if (opts.flag) return path.resolve(opts.cwd, opts.flag);
  if (opts.env) return path.resolve(opts.cwd, opts.env);
  let dir = path.resolve(opts.cwd);
  for (;;) {
    if (isDir(path.join(dir, '.organizer'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(opts.cwd);
}

function isDir(p: string): boolean {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function exists(p: string): boolean {
  try { fs.accessSync(p); return true; } catch { return false; }
}

// ---------------------------------------------------------------------------------------------
// Atomic writes

/** The fs operations an atomic write uses; tests inject failures through this. */
export type FsOps = {
  openSync: typeof fs.openSync;
  writeSync: (fd: number, buf: Buffer, offset: number, length: number) => number;
  fsyncSync: typeof fs.fsyncSync;
  closeSync: typeof fs.closeSync;
  renameSync: typeof fs.renameSync;
  unlinkSync: typeof fs.unlinkSync;
  copyFileSync: typeof fs.copyFileSync;
};

export const realFs: FsOps = {
  openSync: fs.openSync,
  writeSync: (fd, buf, offset, length) => fs.writeSync(fd, buf, offset, length),
  fsyncSync: fs.fsyncSync,
  closeSync: fs.closeSync,
  renameSync: fs.renameSync,
  unlinkSync: fs.unlinkSync,
  copyFileSync: fs.copyFileSync,
};

function tmpName(target: string): string {
  return path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
}

function fsyncDir(dir: string): void {
  let fd: number | undefined;
  try {
    fd = fs.openSync(dir, 'r');
    fs.fsyncSync(fd);
  } catch {
    // Directory fsync is best effort (not supported on every filesystem).
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}

/** Write `text` to a temp file in the target's directory, fsync it, and return its path. */
function writeTemp(target: string, text: string, ops: FsOps): string {
  const tmp = tmpName(target);
  let fd: number | undefined;
  try {
    fd = ops.openSync(tmp, 'wx', FILE_MODE);
    const buf = Buffer.from(text, 'utf8');
    let off = 0;
    while (off < buf.length) {
      const n = ops.writeSync(fd, buf, off, buf.length - off);
      if (n <= 0) throw new Error(`short write to ${tmp}`);
      off += n;
    }
    ops.fsyncSync(fd);
    ops.closeSync(fd);
    fd = undefined;
    return tmp;
  } catch (e) {
    if (fd !== undefined) try { ops.closeSync(fd); } catch { /* ignore */ }
    try { ops.unlinkSync(tmp); } catch { /* ignore */ }
    throw e;
  }
}

/** Atomically replace `target` with `text` (temp + fsync + rename). Optionally copy the current file to `bak` first. */
export function atomicWrite(target: string, text: string, opts: { bak?: string; ops?: FsOps } = {}): void {
  const ops = opts.ops ?? realFs;
  const tmp = writeTemp(target, text, ops);
  try {
    if (opts.bak && exists(target)) {
      // Last-known-good copy, itself written atomically so a crash never leaves a torn .bak.
      const bakTmp = tmpName(opts.bak);
      try {
        ops.copyFileSync(target, bakTmp);
        fs.chmodSync(bakTmp, FILE_MODE);
        ops.renameSync(bakTmp, opts.bak);
      } catch (e) {
        try { ops.unlinkSync(bakTmp); } catch { /* ignore */ }
        throw e;
      }
    }
    ops.renameSync(tmp, target);
  } catch (e) {
    try { ops.unlinkSync(tmp); } catch { /* ignore */ }
    throw e;
  }
  fsyncDir(path.dirname(target));
}

function writeJson(target: string, value: unknown, opts: { bak?: string; ops?: FsOps } = {}): void {
  atomicWrite(target, JSON.stringify(value, null, 2) + '\n', opts);
}

// ---------------------------------------------------------------------------------------------
// Workspace doc

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: DIR_MODE });
  try { fs.chmodSync(dir, DIR_MODE); } catch { /* ignore */ }
}

/** Append `.organizer` to the workspace's .gitignore unless a line already ignores it. */
export function ensureGitignore(workspace: string): boolean {
  const file = path.join(workspace, '.gitignore');
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { /* absent */ }
  const ignored = text.split(/\r?\n/).some((l) => /^\/?\.organizer\/?$/.test(l.trim()));
  if (ignored) return false;
  const sep = text.length === 0 || text.endsWith('\n') ? '' : '\n';
  fs.writeFileSync(file, `${text}${sep}.organizer/\n`);
  return true;
}

/** Create .organizer/ (0700), pending/, an empty workspace.json if absent, and the .gitignore line. */
export function initWorkspace(workspace: string): { workspace: string; created: boolean } {
  const p = paths(workspace);
  const created = !isDir(p.dir);
  ensureDir(p.dir);
  ensureDir(p.pending);
  if (!exists(p.doc)) writeJson(p.doc, emptyDoc());
  if (created) ensureGitignore(p.workspace);
  return { workspace: p.workspace, created };
}

export function isInitialized(workspace: string): boolean {
  return exists(paths(workspace).doc);
}

/** Parse a workspace.json text; throws ShellError('corrupt') naming the .bak. */
function parseDoc(text: string, file: string, bak: string): WorkspaceDoc {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new ShellError('corrupt', `${file} is not valid JSON (${(e as Error).message}). The last-known-good copy is ${bak}; run \`org recover\` to restore it.`);
  }
  const parsed = WorkspaceDoc.safeParse(raw);
  if (!parsed.success) {
    throw new ShellError(
      'corrupt',
      `${file} does not match the WorkspaceDoc schema. The last-known-good copy is ${bak}; run \`org recover\` to restore it.`,
      parsed.error.issues.slice(0, 20).map((i) => `${i.path.join('.')}: ${i.message}`),
    );
  }
  return parsed.data;
}

export function loadDoc(workspace: string): WorkspaceDoc {
  const p = paths(workspace);
  let text: string;
  try {
    text = fs.readFileSync(p.doc, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new ShellError('not_initialized', `No organizer workspace at ${p.workspace} (missing ${p.doc}). Run \`org init\`.`);
    }
    throw e;
  }
  return parseDoc(text, p.doc, p.bak);
}

/** Atomically persist the doc; the current file becomes workspace.json.bak just before the rename. */
export function saveDoc(workspace: string, doc: WorkspaceDoc, ops: FsOps = realFs): void {
  const p = paths(workspace);
  writeJson(p.doc, doc, { bak: p.bak, ops });
}

/**
 * Explicit recovery: restore workspace.json from workspace.json.bak. The current file is kept as
 * workspace.json.corrupt-<timestamp>. Refuses when the current file is valid unless `force`.
 */
export function recover(workspace: string, opts: { force?: boolean; now?: Date } = {}): { restored: true; from: string; corruptCopy: string | null; revision: number } {
  const p = paths(workspace);
  if (!exists(p.bak)) throw new ShellError('no_backup', `No backup at ${p.bak}; nothing to recover.`);
  const bakDoc = parseDoc(fs.readFileSync(p.bak, 'utf8'), p.bak, p.bak);
  let currentValid = false;
  if (exists(p.doc)) {
    try { parseDoc(fs.readFileSync(p.doc, 'utf8'), p.doc, p.bak); currentValid = true; } catch { /* corrupt */ }
  }
  if (currentValid && !opts.force) {
    throw new ShellError('not_corrupt', `${p.doc} is valid; refusing to replace it with ${p.bak}. Pass --force to restore the backup anyway.`);
  }
  let corruptCopy: string | null = null;
  if (exists(p.doc)) {
    const stamp = (opts.now ?? new Date()).toISOString().replace(/[:.]/g, '-');
    corruptCopy = `${p.doc}.corrupt-${stamp}`;
    fs.copyFileSync(p.doc, corruptCopy);
    fs.chmodSync(corruptCopy, FILE_MODE);
  }
  writeJson(p.doc, bakDoc); // no .bak rotation: the .bak stays the last-known-good copy
  return { restored: true, from: p.bak, corruptCopy, revision: bakDoc.state.revision };
}

// ---------------------------------------------------------------------------------------------
// Instance lock

export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function readPidFile(file: string): number | null {
  try {
    const n = Number.parseInt(fs.readFileSync(file, 'utf8').trim(), 10);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function readText(file: string): string | null {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}

/**
 * Test seams. `afterStaleCheck` runs after a lock is judged stale, before it is renamed away. `link`
 * replaces fs.linkSync (e.g. to simulate a filesystem without hard links).
 */
export type LockHooks = { afterStaleCheck?: (staleContent: string) => void; link?: (existing: string, target: string) => void };

/** link(2) errors that mean "this filesystem has no hard links", not "the lock exists". */
const NO_HARD_LINKS = new Set(['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS']);

/** An unparseable or empty lock younger than this is taken to be one being written, so it is live. */
export const LOCK_YOUNG_MS = 10_000;

/** "<pid> <token>" (or a bare "<pid>" from older builds); anything else is unparseable. */
function parseLock(text: string): number | null {
  const m = /^(\d+)(?: [0-9a-f]{16})?\s*$/.exec(text);
  return m ? Number.parseInt(m[1] as string, 10) : null;
}

function writeExclusive(file: string, content: string): void {
  const fd = fs.openSync(file, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY, FILE_MODE);
  try {
    const buf = Buffer.from(content, 'utf8');
    let off = 0;
    while (off < buf.length) off += fs.writeSync(fd, buf, off, buf.length - off);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Create `target` holding `content`, failing with EEXIST if it exists. The content goes to a private temp
 * file that is hard-linked into place, so the file is never visible empty. On a filesystem without hard
 * links it falls back to an O_EXCL create of `target` itself (briefly visible empty: see LOCK_YOUNG_MS).
 */
function placeExclusive(target: string, content: string, link: (existing: string, target: string) => void): void {
  const tmp = `${target}.new-${process.pid}-${randomBytes(4).toString('hex')}`;
  let fallback = false;
  try {
    writeExclusive(tmp, content);
    link(tmp, target);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === undefined || !NO_HARD_LINKS.has(code)) throw e;
    fallback = true;
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
  if (fallback) writeExclusive(target, content);
}

/** The value acquireLock returns: call it to release; `held()` says whether server.lock is still exactly ours. */
export type Lock = (() => void) & { content: string; held: () => boolean };

/**
 * Exclusive instance lock. server.lock holds "<pid> <token>" (pid first, so lockHolder still reads it);
 * the token is fresh per acquisition. It is created exclusively (placeExclusive: fails if the lock exists).
 * A lock whose pid is dead is taken over safely: it is renamed away to a unique name, the renamed file is
 * checked to be the very stale content that was examined (otherwise a racing server's fresh lock was moved:
 * it is put back and this attempt fails), and only then is the new lock created. An unparseable or empty
 * lock younger than LOCK_YOUNG_MS counts as live. release() removes the lock only while it still holds this
 * acquisition's token, so a loser can never delete a winner's lock.
 *
 * Acquisition alone cannot rule out every interleaving (three racing servers, or a crash between the rename
 * and the put-back), so the server also checks `held()` before every workspace write (SPEC §4.2).
 */
export function acquireLock(workspace: string, hooks: LockHooks = {}): Lock {
  const p = paths(workspace);
  ensureDir(p.dir);
  const token = randomBytes(8).toString('hex');
  const content = `${process.pid} ${token}`;
  // Looked up at call time, so a test can replace fs.linkSync / fs.renameSync.
  const link = hooks.link ?? ((a: string, b: string) => fs.linkSync(a, b));
  for (let attempt = 0; attempt < 5; attempt++) {
    let won = false;
    try {
      placeExclusive(p.lock, content, link);
      won = true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
    if (won) {
      fsyncDir(p.dir);
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        if (readText(p.lock) === content) try { fs.unlinkSync(p.lock); } catch { /* ignore */ }
      };
      return Object.assign(release, { content, held: () => !released && readText(p.lock) === content });
    }
    const seen = readText(p.lock);
    if (seen === null) continue; // vanished between open and read: try again
    const holder = parseLock(seen);
    if (holder !== null && pidAlive(holder)) {
      throw new ShellError('locked', `Another organizer server (pid ${holder}) holds ${p.lock}. Only one writer may run per workspace.`);
    }
    if (holder === null) {
      let age = Infinity;
      try { age = Date.now() - fs.statSync(p.lock).mtimeMs; } catch { continue; }
      if (age < LOCK_YOUNG_MS) {
        throw new ShellError('locked', `${p.lock} is empty or unreadable and only ${Math.max(0, Math.round(age))} ms old: another server is probably creating it. Only one writer may run per workspace.`);
      }
    }
    // Stale (dead pid, or unreadable and old). Move it aside under a unique name; a plain unlink could
    // delete a lock another server created after we looked.
    hooks.afterStaleCheck?.(seen);
    const aside = `${p.lock}.stale-${process.pid}-${randomBytes(4).toString('hex')}`;
    try {
      fs.renameSync(p.lock, aside);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue; // someone else moved it: retry
      throw e;
    }
    const moved = readText(aside);
    if (moved !== seen) {
      // We moved a lock that was created after our stale check. Put it back without overwriting anything.
      if (moved !== null) try { placeExclusive(p.lock, moved, link); } catch { /* a third server took the slot; its lock stands */ }
      try { fs.unlinkSync(aside); } catch { /* ignore */ }
      const now = readPidFile(p.lock);
      throw new ShellError('locked', `Another organizer server${now !== null ? ` (pid ${now})` : ''} took over ${p.lock} first. Only one writer may run per workspace.`);
    }
    try { fs.unlinkSync(aside); } catch { /* ignore */ }
  }
  throw new ShellError('locked', `Could not acquire ${p.lock}.`);
}

/** The pid holding server.lock if that process is alive. */
export function lockHolder(workspace: string): number | null {
  const pid = readPidFile(paths(workspace).lock);
  return pid !== null && pidAlive(pid) ? pid : null;
}

// ---------------------------------------------------------------------------------------------
// server.json

export type ServerInfo = { port: number; pid: number; startedAt: string };

export function writeServerInfo(workspace: string, info: ServerInfo): void {
  writeJson(paths(workspace).server, info);
}

export function readServerInfo(workspace: string): ServerInfo | null {
  try {
    const v = JSON.parse(fs.readFileSync(paths(workspace).server, 'utf8'));
    if (typeof v?.port === 'number' && typeof v?.pid === 'number') return v as ServerInfo;
    return null;
  } catch {
    return null;
  }
}

export function removeServerInfo(workspace: string, pid = process.pid): void {
  const info = readServerInfo(workspace);
  if (info && info.pid !== pid) return; // someone else's
  try { fs.unlinkSync(paths(workspace).server); } catch { /* ignore */ }
}

// ---------------------------------------------------------------------------------------------
// Bindings

export type StoredBinding = Binding & { workspace: string; attachedAt: string };
export type BindingsFile = { bindings: StoredBinding[] };

export function readBindings(workspace: string): BindingsFile {
  const file = paths(workspace).bindings;
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { bindings: [] };
    throw e;
  }
  let raw: any;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    throw new ShellError('corrupt', `${file} is not valid JSON (${(e as Error).message}). Fix or delete it and re-attach.`);
  }
  if (!raw || !Array.isArray(raw.bindings)) throw new ShellError('corrupt', `${file} has no bindings array.`);
  return { bindings: raw.bindings as StoredBinding[] };
}

export function writeBindings(workspace: string, file: BindingsFile): void {
  const p = paths(workspace);
  ensureDir(p.dir);
  writeJson(p.bindings, file);
}

/** Strip the routing fields; what an ApplyRequest's strict `actor` accepts. */
export function toBinding(b: StoredBinding | Binding): Binding {
  return Binding.parse({ sessionId: b.sessionId, role: b.role, ...(b.betId ? { betId: b.betId } : {}), ...(b.deliverableId ? { deliverableId: b.deliverableId } : {}) });
}

/**
 * Bind a session. One binding per session (re-attaching replaces it). A second tree-manager on a
 * different session is refused unless `force`; with force the old tree-manager binding is removed.
 */
export function attach(workspace: string, binding: Binding, opts: { force?: boolean; now?: Date } = {}): { binding: StoredBinding; replaced?: StoredBinding } {
  const b = Binding.parse(binding);
  const file = readBindings(workspace);
  let replaced: StoredBinding | undefined;
  if (b.role === 'tree-manager') {
    const other = file.bindings.find((x) => x.role === 'tree-manager' && x.sessionId !== b.sessionId);
    if (other && !opts.force) {
      throw new ShellError('tree_manager_exists', `Session ${other.sessionId} is already the tree manager. Re-run with --force to replace it.`, [JSON.stringify(other)]);
    }
    if (other) replaced = other;
  }
  const previous = file.bindings.find((x) => x.sessionId === b.sessionId);
  const stored: StoredBinding = { ...b, workspace: paths(workspace).workspace, attachedAt: (opts.now ?? new Date()).toISOString() };
  const bindings = file.bindings.filter((x) => x.sessionId !== b.sessionId && x !== replaced);
  bindings.push(stored);
  writeBindings(workspace, { bindings });
  return replaced ? { binding: stored, replaced } : previous ? { binding: stored, replaced: previous } : { binding: stored };
}

export function findBinding(workspace: string, q: { session?: string; role?: string }): StoredBinding | null {
  const { bindings } = readBindings(workspace);
  if (q.session) return bindings.find((b) => b.sessionId === q.session) ?? null;
  if (q.role) {
    const matches = bindings.filter((b) => b.role === q.role);
    return matches.length ? matches[matches.length - 1] : null;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Spool (pending/)

/** File name for a request id: the id itself when filesystem-safe, otherwise a hex encoding. */
export function spoolFileName(requestId: string): string {
  if (/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,150}$/.test(requestId)) return `${requestId}.json`;
  return `x-${Buffer.from(requestId, 'utf8').toString('hex').slice(0, 200)}.json`;
}

/**
 * A spool file is an envelope { spooledAt, seq, request }. `seq` orders the queue: it is
 * max(now in µs, highest existing seq + 1) when a request is first spooled and is kept when the same
 * requestId is spooled again, so a retry never moves a report behind newer ones. Files written before
 * the envelope (a bare ApplyRequest) are still read; their seq is their mtime in µs.
 */
export type SpoolEnvelope = { spooledAt: string; seq: number; request: ApplyRequest };

function readSpoolFile(file: string): { request: ApplyRequest | null; seq: number; error?: string } {
  let mtimeSeq = 0;
  try { mtimeSeq = Math.floor(fs.statSync(file).mtimeMs * 1000); } catch { /* ignore */ }
  let raw: any;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return { request: null, seq: mtimeSeq, error: (e as Error).message };
  }
  const isEnvelope = raw && typeof raw === 'object' && !Array.isArray(raw) && 'request' in raw && !('actor' in raw);
  const parsed = ApplyRequest.safeParse(isEnvelope ? raw.request : raw);
  const seq = isEnvelope && Number.isSafeInteger(raw.seq) ? raw.seq : mtimeSeq;
  return parsed.success ? { request: parsed.data, seq } : { request: null, seq, error: 'not an ApplyRequest' };
}

function spoolNames(dir: string): string[] {
  try {
    return fs.readdirSync(dir).filter((n) => n.endsWith('.json') && !n.startsWith('.'));
  } catch {
    return [];
  }
}

export function spoolWrite(workspace: string, request: ApplyRequest, now: Date = new Date()): string {
  const p = paths(workspace);
  ensureDir(p.dir);
  ensureDir(p.pending);
  const req = ApplyRequest.parse(request);
  const name = spoolFileName(req.requestId);
  const file = path.join(p.pending, name);
  let seq: number;
  let spooledAt = now.toISOString();
  if (exists(file)) {
    const prev = readSpoolFile(file);
    seq = prev.seq;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (typeof raw?.spooledAt === 'string') spooledAt = raw.spooledAt;
    } catch { /* keep now */ }
  } else {
    let max = 0;
    for (const n of spoolNames(p.pending)) max = Math.max(max, readSpoolFile(path.join(p.pending, n)).seq);
    seq = Math.max(now.getTime() * 1000, max + 1);
  }
  const envelope: SpoolEnvelope = { spooledAt, seq, request: req };
  writeJson(file, envelope);
  return file;
}

export type SpoolItem = { file: string; request: ApplyRequest | null; error?: string; seq: number };

/** Spooled requests, oldest first (seq, then name). Unreadable files are listed with `error`. */
export function spoolList(workspace: string): SpoolItem[] {
  const dir = paths(workspace).pending;
  const items: SpoolItem[] = spoolNames(dir).map((n) => {
    const file = path.join(dir, n);
    const r = readSpoolFile(file);
    return r.request ? { file, request: r.request, seq: r.seq } : { file, request: null, error: r.error, seq: r.seq };
  });
  return items.sort((a, b) => a.seq - b.seq || a.file.localeCompare(b.file));
}

/**
 * Move a spooled file that can never succeed (the server answered 4xx, or it is unreadable) to
 * pending/rejected/<name> as { rejectedAt, status?, error, original }, so it no longer blocks sync.
 */
export function spoolReject(workspace: string, file: string, info: { status?: number; error: { code: string; message: string; details?: string[] } }, now: Date = new Date()): string {
  const p = paths(workspace);
  const dir = path.join(p.pending, 'rejected');
  ensureDir(dir);
  let original: unknown = null;
  try { original = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { try { original = fs.readFileSync(file, 'utf8'); } catch { /* gone */ } }
  const target = path.join(dir, path.basename(file));
  writeJson(target, { rejectedAt: now.toISOString(), ...(info.status !== undefined ? { status: info.status } : {}), error: info.error, original });
  spoolDelete(file);
  return target;
}

export function spoolCount(workspace: string): number {
  return spoolNames(paths(workspace).pending).length;
}

export function spoolDelete(file: string): void {
  try { fs.unlinkSync(file); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
}
