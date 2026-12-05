// The single-writer localhost server (docs/CONTRACTS.md "HTTP", SPEC §4.1-4.2).
// GET /state, POST /apply, and the built UI from dist/. One in-process promise queue serializes
// every apply; the doc is persisted only when a non-replayed apply succeeds.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { applyRequest } from '../core/reduce';
import { ApplyRequest, OrgError, type WorkspaceDoc } from '../core/types';
import {
  ShellError, acquireLock, initWorkspace, loadDoc, paths, realFs, removeServerInfo, saveDoc, spoolCount, writeServerInfo, type FsOps,
} from './json';

export const DEFAULT_PORT = 4317;
const MAX_BODY = 8 * 1024 * 1024;
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DIST = path.resolve(HERE, '../../dist');
/** The repo's bin/org, reported by GET /state so the UI's prompts name the CLI by absolute path. */
export const ORG_BIN = path.resolve(HERE, '../../bin/org');

export type StartOptions = {
  workspace: string;
  port?: number;            // 0 = any free port
  distDir?: string;
  log?: (line: string) => void;
  fsOps?: FsOps;            // test seam for persistence failures
  /**
   * Called once when server.lock no longer holds this server's own content at write time (another server
   * took it over, or it was removed). The write is refused (500 lock_lost) before this runs. `org serve`
   * logs and exits non-zero; the default only logs, so an in-process caller decides.
   */
  onLockLost?: (message: string) => void;
};
export type RunningServer = {
  port: number;
  workspace: string;
  instance: string;          // GET /state's `instance`, fixed for this server's lifetime
  close: () => Promise<void>;
  releaseSync: () => void;   // last-resort synchronous cleanup: server.json and this server's own lock
};

const HTTP_STATUS: Record<OrgError['code'], number> = { invalid: 400, forbidden: 403, not_found: 404, stale: 409, conflict: 409 };

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

export const newId = (prefix: string): string => `${prefix}-${randomBytes(4).toString('hex')}`;

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

function sendError(res: http.ServerResponse, status: number, code: string, message: string, details: string[] = []): void {
  sendJson(res, status, { error: { code, message, details } });
}

/**
 * Read a request body up to MAX_BODY bytes. Past the limit it keeps reading and discarding (the server is
 * localhost-only), so the caller can answer 413 once the body has ended: destroying the socket with unread
 * request bytes resets the connection, the client never sees the 413, and would spool the report.
 */
function readBody(req: http.IncomingMessage): Promise<{ text: string } | { tooLarge: true }> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    let settled = false;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        over = true;
        chunks.length = 0;
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(over ? { tooLarge: true } : { text: Buffer.concat(chunks).toString('utf8') });
    });
    req.on('error', (e) => {
      if (settled) return;
      settled = true;
      reject(e);
    });
  });
}

/** Resolve a URL path inside `root`; null when it escapes (traversal, symlink) or is malformed. */
export function resolveStatic(root: string, urlPath: string): string | null | 'bad' | 'forbidden' {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return 'bad';
  }
  if (decoded.includes('\0')) return 'bad';
  if (decoded.split(/[\\/]/).includes('..')) return 'forbidden';
  const rootReal = (() => { try { return fs.realpathSync(root); } catch { return null; } })();
  if (!rootReal) return null;
  const candidate = path.resolve(rootReal, '.' + path.posix.normalize('/' + decoded.replace(/\\/g, '/')));
  if (candidate !== rootReal && !candidate.startsWith(rootReal + path.sep)) return null;
  let real: string;
  try {
    real = fs.realpathSync(candidate);
  } catch {
    return null;
  }
  if (real !== rootReal && !real.startsWith(rootReal + path.sep)) return null;
  try {
    if (fs.statSync(real).isDirectory()) {
      const index = path.join(real, 'index.html');
      return fs.existsSync(index) ? index : null;
    }
  } catch {
    return null;
  }
  return real;
}

/** Start the single writer. Throws ShellError('locked') when another server holds the workspace. */
export async function startServer(opts: StartOptions): Promise<RunningServer> {
  const workspace = paths(opts.workspace).workspace;
  const distDir = path.resolve(opts.distDir ?? DEFAULT_DIST);
  const log = opts.log ?? (() => {});
  const ops = opts.fsOps ?? realFs;

  initWorkspace(workspace);
  const lock = acquireLock(workspace);
  const release = lock;
  // Fixed for this server's lifetime. GET /state 304s only for a client that names it, so a browser kept
  // open across a restart (or `org recover`, or another workspace on the same port) always gets fresh data.
  const instance = randomBytes(8).toString('hex');
  let doc: WorkspaceDoc;
  try {
    doc = loadDoc(workspace);
  } catch (e) {
    release();
    throw e;
  }

  // One queue: each apply runs after the previous one settles, whatever its outcome.
  let tail: Promise<unknown> = Promise.resolve();
  const enqueue = <T>(fn: () => T | Promise<T>): Promise<T> => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  };

  // Single writer at write time: acquisition alone cannot exclude every race (three servers, or a crash
  // between a takeover's rename and its put-back), so every save first checks that server.lock is still
  // exactly this server's. A momentary gap (a racing takeover renames our lock and puts it back at once)
  // is re-checked once after a short wait before the server gives up.
  let lockLost = false;
  const checkLock = async (): Promise<void> => {
    if (!lockLost && !lock.held()) {
      await new Promise((r) => setTimeout(r, 100));
      if (!lock.held()) lockLost = true;
    }
    if (lockLost) throw new ShellError('lock_lost', `${paths(workspace).lock} no longer holds this server's lock (pid ${process.pid}); refusing to write. Another server may own the workspace; restart with \`org serve\`.`);
  };
  let lockLostReported = false;

  const handleApply = async (req: http.IncomingMessage, res: http.ServerResponse) => {
    let body: unknown;
    let read: Awaited<ReturnType<typeof readBody>>;
    try {
      read = await readBody(req);
    } catch (e) {
      return sendError(res, 400, 'invalid', `could not read the request body: ${(e as Error).message}`);
    }
    if ('tooLarge' in read) return sendError(res, 413, 'too_large', `request body exceeds ${MAX_BODY} bytes`);
    try {
      body = JSON.parse(read.text);
    } catch (e) {
      return sendError(res, 400, 'invalid', `request body is not JSON: ${(e as Error).message}`);
    }
    const parsed = ApplyRequest.safeParse(body);
    if (!parsed.success) {
      return sendError(res, 400, 'invalid', 'request does not match ApplyRequest', parsed.error.issues.slice(0, 30).map((i) => `${i.path.join('.')}: ${i.message}`));
    }
    const request = parsed.data;
    try {
      const out = await enqueue(async () => {
        const r = applyRequest(doc, request, { at: new Date().toISOString(), newId });
        if (!r.replayed) {
          await checkLock(); // throws -> nothing persisted
          saveDoc(workspace, r.doc, ops); // throws -> in-memory doc stays as it was
          doc = r.doc;
        }
        return { ...r.result, replayed: r.replayed };
      });
      log(`apply ${request.requestId} by ${request.actor.role}:${request.actor.sessionId} -> revision ${out.revision}${out.replayed ? ' (replayed)' : ''}`);
      sendJson(res, 200, out);
    } catch (e) {
      if (e instanceof OrgError) {
        log(`apply ${request.requestId} rejected: ${e.code} ${e.message}`);
        return sendError(res, HTTP_STATUS[e.code] ?? 400, e.code, e.message, e.details);
      }
      if (e instanceof ShellError && e.code === 'lock_lost') {
        log(`apply ${request.requestId} refused: ${e.message}`);
        sendError(res, 500, 'lock_lost', `apply refused and nothing was persisted: ${e.message}`);
        if (!lockLostReported) {
          lockLostReported = true;
          res.once('finish', () => (opts.onLockLost ?? log)(e.message));
        }
        return;
      }
      log(`apply ${request.requestId} failed: ${(e as Error).message}`);
      return sendError(res, 500, 'internal', `apply failed and nothing was persisted: ${(e as Error).message}`);
    }
  };

  const handleState = (url: URL, res: http.ServerResponse) => {
    const since = url.searchParams.get('since');
    const spoolNow = spoolCount(workspace);
    const spoolSeen = url.searchParams.get('spool');
    const spoolSame = spoolSeen === null || Number(spoolSeen) === spoolNow;
    const sameInstance = url.searchParams.get('instance') === instance;
    if (sameInstance && since !== null && /^\d+$/.test(since) && Number(since) === doc.state.revision && spoolSame) {
      res.writeHead(304, { 'cache-control': 'no-store' });
      return res.end();
    }
    sendJson(res, 200, { state: doc.state, spool: spoolNow, workspace, instance, orgBin: ORG_BIN });
  };

  const handleStatic = (rawPath: string, method: string, res: http.ServerResponse) => {
    if (!fs.existsSync(distDir)) {
      res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('UI not built: run `pnpm build` to create dist/.\n');
    }
    const file = resolveStatic(distDir, rawPath);
    if (file === 'bad') return sendError(res, 400, 'invalid', 'malformed path');
    if (file === 'forbidden') return sendError(res, 403, 'forbidden', 'path traversal is not allowed');
    if (!file) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('not found\n');
    }
    const type = CONTENT_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    const stat = fs.statSync(file);
    res.writeHead(200, { 'content-type': type, 'content-length': stat.size, 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' });
    if (method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  };

  const server = http.createServer((req, res) => {
    const rawUrl = req.url ?? '/';
    const q = rawUrl.indexOf('?');
    const rawPath = q === -1 ? rawUrl : rawUrl.slice(0, q);
    let url: URL;
    try {
      url = new URL(rawUrl, 'http://127.0.0.1');
    } catch {
      return sendError(res, 400, 'invalid', 'malformed URL');
    }
    const method = req.method ?? 'GET';
    try {
      if (rawPath === '/state') {
        if (method !== 'GET' && method !== 'HEAD') return sendError(res, 405, 'invalid', 'GET /state only');
        return handleState(url, res);
      }
      if (rawPath === '/apply') {
        if (method !== 'POST') return sendError(res, 405, 'invalid', 'POST /apply only');
        return void handleApply(req, res);
      }
      if (method !== 'GET' && method !== 'HEAD') return sendError(res, 405, 'invalid', 'method not allowed');
      return handleStatic(rawPath, method, res);
    } catch (e) {
      if (!res.headersSent) sendError(res, 500, 'internal', (e as Error).message);
      else res.destroy();
    }
  });

  const sockets = new Set<import('node:net').Socket>();
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(opts.port ?? DEFAULT_PORT, '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
  } catch (e) {
    release();
    const err = e as NodeJS.ErrnoException;
    if (err.code === 'EADDRINUSE') throw new ShellError('port_in_use', `port ${opts.port} on 127.0.0.1 is already in use`);
    throw e;
  }
  const port = (server.address() as import('node:net').AddressInfo).port;
  writeServerInfo(workspace, { port, pid: process.pid, startedAt: new Date().toISOString() });
  log(`organizer serving ${workspace} on http://127.0.0.1:${port} (pid ${process.pid})`);

  let closing: Promise<void> | null = null;
  const close = () => {
    if (closing) return closing;
    closing = (async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        for (const s of sockets) s.destroy();
      });
      await tail; // let an in-flight apply finish persisting
      removeServerInfo(workspace);
      release();
    })();
    return closing;
  };
  const releaseSync = () => {
    removeServerInfo(workspace);
    release();
  };
  return { port, workspace, instance, close, releaseSync };
}

/** Foreground entry used by `org serve` and `tsx src/shell/server.ts`. Exits on SIGINT/SIGTERM after cleanup. */
export async function serveForeground(opts: { workspace: string; port?: number; distDir?: string }): Promise<RunningServer> {
  const log = (line: string) => process.stdout.write(`${new Date().toISOString()} ${line}\n`);
  const onLockLost = (message: string) => {
    log(`lock lost: ${message}; exiting`);
    // Not ours any more: remove server.json only if it is still ours, and never touch the lock.
    try { removeServerInfo(opts.workspace); } catch { /* ignore */ }
    process.exit(1);
  };
  const running = await startServer({ ...opts, log, onLockLost });
  const stop = (sig: string) => {
    log(`received ${sig}; shutting down`);
    running.close().then(() => process.exit(0), () => process.exit(1));
  };
  process.once('SIGINT', () => stop('SIGINT'));
  process.once('SIGTERM', () => stop('SIGTERM'));
  process.once('exit', () => {
    // Last-resort synchronous cleanup if the process exits another way (removes only our own lock).
    try { running.releaseSync(); } catch { /* ignore */ }
  });
  return running;
}

export function portFrom(flag: string | undefined, env: string | undefined): number {
  const raw = flag ?? env;
  if (raw === undefined || raw === '') return DEFAULT_PORT;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 65535) throw new ShellError('invalid', `invalid port: ${raw}`);
  return n;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const args = process.argv.slice(2);
  const get = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const workspace = path.resolve(get('--workspace') ?? process.env.ORG_WORKSPACE ?? process.cwd());
  serveForeground({ workspace, port: portFrom(get('--port'), process.env.ORG_PORT) }).catch((e) => {
    process.stderr.write(JSON.stringify({ error: { code: (e as any).code ?? 'internal', message: (e as Error).message } }) + '\n');
    process.exit(1);
  });
}
