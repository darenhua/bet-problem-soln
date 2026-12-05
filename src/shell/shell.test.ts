// Shell tests (SPEC §10.1 persistence/restart/spool rows) against the real reducer.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { selectPending } from '../core/select';
import { WorkspaceDoc, emptyDoc } from '../core/types';
import {
  ShellError, acquireLock, initWorkspace, loadDoc, paths, readServerInfo, realFs, saveDoc, spoolList, spoolWrite, type FsOps,
} from './json';
import { startServer, type RunningServer } from './server';
import { runCli } from './cli';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRATCH = process.env.ORG_TEST_TMP ?? '/tmp/claude-1000/s/604217136707/scratchpad';
fs.mkdirSync(SCRATCH, { recursive: true });

const servers: RunningServer[] = [];
afterEach(async () => {
  while (servers.length) await servers.pop()!.close().catch(() => {});
});

function makeWs(): string {
  return fs.mkdtempSync(path.join(SCRATCH, 'ws-'));
}

async function serve(ws: string, extra: Partial<Parameters<typeof startServer>[0]> = {}): Promise<RunningServer> {
  const s = await startServer({ workspace: ws, port: 0, ...extra });
  servers.push(s);
  return s;
}

async function cli(argv: string[], opts: { cwd?: string; stdin?: string; env?: Record<string, string> } = {}) {
  let out = '';
  let err = '';
  const code = await runCli(argv, {
    cwd: opts.cwd ?? process.cwd(),
    env: opts.env ?? {},
    readStdin: async () => opts.stdin ?? '',
    out: (t) => { out += t; },
    err: (t) => { err += t; },
  });
  const parse = (t: string) => { try { return JSON.parse(t); } catch { return t; } };
  return { code, out: parse(out), err: parse(err), rawOut: out };
}

const ctx = (text: string) => JSON.stringify({ kind: 'context', text, refs: [] });

/** Raw HTTP so the client never normalises the path. */
function raw(port: number, p: string, method = 'GET'): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: p, method }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function attachPair(ws: string) {
  expect((await cli(['attach', 'tree-manager', '--session', 'tm', '--workspace', ws])).code).toBe(0);
  expect((await cli(['attach', 'execution', '--session', 'ex', '--workspace', ws])).code).toBe(0);
}

describe('json persistence', () => {
  it('init creates 0700 dir, 0600 files, empty doc and the .gitignore line once', () => {
    const ws = makeWs();
    fs.writeFileSync(path.join(ws, '.gitignore'), 'node_modules');
    initWorkspace(ws);
    initWorkspace(ws);
    const p = paths(ws);
    expect(fs.statSync(p.dir).mode & 0o777).toBe(0o700);
    expect(fs.statSync(p.doc).mode & 0o777).toBe(0o600);
    expect(loadDoc(ws)).toEqual(emptyDoc());
    expect(fs.readFileSync(path.join(ws, '.gitignore'), 'utf8')).toBe('node_modules\n.organizer/\n');
  });

  it('a failing rename leaves the old workspace.json intact and no temp file behind', () => {
    const ws = makeWs();
    initWorkspace(ws);
    const before = fs.readFileSync(paths(ws).doc, 'utf8');
    const failing: FsOps = {
      ...realFs,
      renameSync: (from, to) => {
        if (to === paths(ws).doc) throw new Error('injected rename failure');
        return realFs.renameSync(from, to);
      },
    };
    const next = emptyDoc();
    next.state.revision = 7;
    expect(() => saveDoc(ws, next, failing)).toThrow('injected rename failure');
    expect(fs.readFileSync(paths(ws).doc, 'utf8')).toBe(before);
    expect(fs.readdirSync(paths(ws).dir).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('a write that fails mid-way leaves no partial file', () => {
    const ws = makeWs();
    initWorkspace(ws);
    const before = fs.readFileSync(paths(ws).doc, 'utf8');
    let calls = 0;
    const failing: FsOps = {
      ...realFs,
      writeSync: (fd, buf, off, len) => {
        calls++;
        if (calls === 1) return realFs.writeSync(fd, buf, off, Math.min(len, 10)); // partial
        throw new Error('injected ENOSPC');
      },
    };
    expect(() => saveDoc(ws, emptyDoc(), failing)).toThrow('injected ENOSPC');
    expect(fs.readFileSync(paths(ws).doc, 'utf8')).toBe(before);
    expect(fs.readdirSync(paths(ws).dir).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('invalid JSON names the .bak; org recover restores it only when asked', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    const d1 = emptyDoc(); d1.state.revision = 1;
    const d2 = emptyDoc(); d2.state.revision = 2;
    saveDoc(ws, d1);
    saveDoc(ws, d2); // .bak now holds revision 1
    expect(WorkspaceDoc.parse(JSON.parse(fs.readFileSync(paths(ws).bak, 'utf8'))).state.revision).toBe(1);
    fs.writeFileSync(paths(ws).doc, '{"state": {"revis');
    expect(() => loadDoc(ws)).toThrow(ShellError);
    expect(() => loadDoc(ws)).toThrow(paths(ws).bak);
    const read = await cli(['read', '--workspace', ws]);
    expect(read.code).toBe(1);
    expect(read.err.error.code).toBe('corrupt');
    expect(read.err.error.message).toContain('org recover');
    const rec = await cli(['recover', '--workspace', ws]);
    expect(rec.code).toBe(0);
    expect(rec.out.revision).toBe(1);
    expect(fs.readFileSync(rec.out.corruptCopy, 'utf8')).toBe('{"state": {"revis');
    expect((await cli(['read', '--workspace', ws])).out.revision).toBe(1);
    // A valid workspace.json is not replaced without --force.
    const again = await cli(['recover', '--workspace', ws]);
    expect(again.code).toBe(1);
    expect(again.err.error.code).toBe('not_corrupt');
  });

  it('a schema-invalid doc is also refused with the .bak named', () => {
    const ws = makeWs();
    initWorkspace(ws);
    fs.writeFileSync(paths(ws).doc, JSON.stringify({ state: { revision: 'x' }, receipts: {} }));
    expect(() => loadDoc(ws)).toThrow(/workspace\.json\.bak/);
  });

  it('lock is exclusive; a stale lock with a dead pid is taken over', async () => {
    const ws = makeWs();
    await serve(ws);
    await expect(startServer({ workspace: ws, port: 0 })).rejects.toMatchObject({ code: 'locked' });
    expect(() => acquireLock(ws)).toThrow(/holds/);

    const ws2 = makeWs();
    initWorkspace(ws2);
    const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']).stdout.toString();
    fs.writeFileSync(paths(ws2).lock, dead);
    const s = await serve(ws2);
    expect(fs.readFileSync(paths(ws2).lock, 'utf8')).toBe(String(process.pid));
    await s.close();
    expect(fs.existsSync(paths(ws2).lock)).toBe(false);
    expect(fs.existsSync(paths(ws2).server)).toBe(false);
  });

  it('spool files are unique per request id and filesystem-safe', () => {
    const ws = makeWs();
    initWorkspace(ws);
    const req = (requestId: string) => ({ actor: { sessionId: 's', role: 'execution' as const }, requestId, commands: [{ type: 'submit' as const, scope: {}, payload: { kind: 'context' as const, text: 't', refs: [] } }] });
    spoolWrite(ws, req('a'));
    spoolWrite(ws, req('a'));
    spoolWrite(ws, req('../../evil'));
    const items = spoolList(ws);
    expect(items).toHaveLength(2);
    for (const i of items) expect(path.dirname(i.file)).toBe(paths(ws).pending);
    expect(fs.statSync(items[0].file).mode & 0o777).toBe(0o600);
  });
});

describe('bindings', () => {
  it('a second tree-manager needs --force; lookups by session and role', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    const a = await cli(['attach', 'tree-manager', '--session', 's1', '--workspace', ws]);
    expect(a.code).toBe(0);
    expect(a.out.binding).toMatchObject({ sessionId: 's1', role: 'tree-manager', workspace: paths(ws).workspace });
    const b = await cli(['attach', 'tree-manager', '--session', 's2', '--workspace', ws]);
    expect(b.code).toBe(1);
    expect(b.err.error.code).toBe('tree_manager_exists');
    const c = await cli(['attach', 'tree-manager', '--session', 's2', '--force', '--workspace', ws]);
    expect(c.code).toBe(0);
    expect(c.out.replaced.sessionId).toBe('s1');
    expect((await cli(['binding', '--role', 'tree-manager', '--workspace', ws])).out.sessionId).toBe('s2');
    expect((await cli(['binding', '--session', 's1', '--workspace', ws])).out).toBeNull();
    // Re-attaching the same session as another role replaces its binding (one per session).
    await cli(['attach', 'execution', 'B1', 'D1', '--session', 's3', '--workspace', ws]);
    await cli(['attach', 'reviewer', 'B1', '--session', 's3', '--workspace', ws]);
    const s3 = (await cli(['binding', '--session', 's3', '--workspace', ws])).out;
    expect(s3).toMatchObject({ role: 'reviewer', betId: 'B1' });
    expect(s3.deliverableId).toBeUndefined();
    expect(fs.statSync(paths(ws).bindings).mode & 0o777).toBe(0o600);
  });

  it('submit without a binding fails with the attach hint', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    const r = await cli(['submit', '-', '--session', 'nobody', '--workspace', ws], { stdin: ctx('x') });
    expect(r.code).toBe(1);
    expect(r.err.error.message).toContain('attach first');
    const r2 = await cli(['submit', '-', '--workspace', ws], { stdin: ctx('x') });
    expect(r2.code).toBe(1);
  });
});

describe('server + CLI against the real reducer', () => {
  it('submit, duplicate submit is not duplicated, pending and read', async () => {
    const ws = makeWs();
    await serve(ws);
    await attachPair(ws);
    const first = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('hello') });
    expect(first.code).toBe(0);
    expect(first.out).toMatchObject({ spooled: false, replayed: false, revision: 1 });
    expect(first.out.requestId).toMatch(/^submit-[-0-9a-f]{16,17}$/);
    const dup = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('hello') });
    expect(dup.out).toMatchObject({ spooled: false, replayed: true, entryId: first.out.entryId, requestId: first.out.requestId });
    const explicit = await cli(['submit', '-', '--session', 'ex', '--request-id', 'r-1', '--workspace', ws], { stdin: ctx('again') });
    const explicitDup = await cli(['submit', '-', '--session', 'ex', '--request-id', 'r-1', '--workspace', ws], { stdin: ctx('again') });
    expect(explicitDup.out.replayed).toBe(true);
    expect(explicitDup.out.entryId).toBe(explicit.out.entryId);
    const pending = await cli(['pending', '--workspace', ws]);
    expect(pending.out).toHaveLength(2);
    expect((await cli(['read', '--workspace', ws])).out.revision).toBe(2);
    // --as fixture actor works without a binding.
    const as = await cli(['submit', '-', '--as', 'execution', '--session', 'fixture-1', '--workspace', ws], { stdin: ctx('fixture') });
    expect(as.out.spooled).toBe(false);
    expect(loadDoc(ws).state.entries.find((e) => e.id === as.out.entryId)?.actor).toBeDefined();
  });

  it('stale expectedRevision returns 409 and leaves state unchanged; the queue keeps working', async () => {
    const ws = makeWs();
    await serve(ws);
    await attachPair(ws);
    const sub = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('a report') });
    const before = fs.readFileSync(paths(ws).doc, 'utf8');
    const ack = (rev: number) => JSON.stringify({ expectedRevision: rev, commands: [{ type: 'ack', reportId: sub.out.entryId, disposition: 'recorded', summary: 'noted' }] });
    const stale = await cli(['apply', '-', '--session', 'tm', '--workspace', ws], { stdin: ack(0) });
    expect(stale.code).toBe(1);
    expect(stale.err.error.code).toBe('stale');
    expect(fs.readFileSync(paths(ws).doc, 'utf8')).toBe(before);
    const ok = await cli(['apply', '-', '--session', 'tm', '--workspace', ws], { stdin: ack(1) });
    expect(ok.code).toBe(0);
    expect(ok.out).toMatchObject({ revision: 2, replayed: false });
    expect((await cli(['pending', '--workspace', ws])).out).toHaveLength(0);
    // Forbidden: execution may not ack.
    const forb = await cli(['apply', '-', '--session', 'ex', '--workspace', ws], { stdin: ack(2) });
    expect(forb.err.error.code).toBe('forbidden');
    // apply refuses an actor in the batch.
    const withActor = await cli(['apply', '-', '--session', 'tm', '--workspace', ws], { stdin: JSON.stringify({ actor: { sessionId: 'x', role: 'tree-manager' }, commands: [] }) });
    expect(withActor.code).toBe(1);
  });

  it('maps errors to HTTP codes over the wire', async () => {
    const ws = makeWs();
    const s = await serve(ws);
    const post = (body: unknown) => fetch(`http://127.0.0.1:${s.port}/apply`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
    expect((await post('{nope')).status).toBe(400);
    expect((await post({ hello: 1 })).status).toBe(400);
    const actor = { sessionId: 'e', role: 'execution' };
    const forbidden = await post({ actor, requestId: 'f1', expectedRevision: 0, commands: [{ type: 'ack', reportId: 'x', disposition: 'recorded', summary: 's' }] });
    expect(forbidden.status).toBe(403);
    const stale = await post({ actor: { sessionId: 't', role: 'tree-manager' }, requestId: 's1', expectedRevision: 5, commands: [{ type: 'ack', reportId: 'x', disposition: 'recorded', summary: 's' }] });
    expect(stale.status).toBe(409);
    expect((await stale.json()).error.code).toBe('stale');
    const notFound = await post({ actor, requestId: 'n1', commands: [{ type: 'submit', scope: { betId: 'nope' }, payload: { kind: 'context', text: 't', refs: [] } }] });
    expect(notFound.status).toBe(404);
    expect((await notFound.json()).error.code).toBe('not_found');
    const sub = (text: string) => ({ actor, requestId: 'c1', commands: [{ type: 'submit', scope: {}, payload: { kind: 'context', text, refs: [] } }] });
    expect((await post(sub('one'))).status).toBe(200);
    const conflict = await post(sub('two'));
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).error.code).toBe('conflict');
    expect((await fetch(`http://127.0.0.1:${s.port}/apply`)).status).toBe(405);
  });

  it('GET /state carries workspace and spool; ?since=<revision> answers 304', async () => {
    const ws = makeWs();
    const s = await serve(ws);
    const r0 = await fetch(`http://127.0.0.1:${s.port}/state`);
    const body = await r0.json();
    expect(body).toMatchObject({ spool: 0, workspace: paths(ws).workspace });
    expect(body.state.revision).toBe(0);
    expect((await fetch(`http://127.0.0.1:${s.port}/state?since=0`)).status).toBe(304);
    await cli(['submit', '-', '--as', 'execution', '--session', 'e', '--workspace', ws], { stdin: ctx('x') });
    const r1 = await fetch(`http://127.0.0.1:${s.port}/state?since=0`);
    expect(r1.status).toBe(200);
    expect((await r1.json()).state.revision).toBe(1);
    expect((await fetch(`http://127.0.0.1:${s.port}/state?since=1`)).status).toBe(304);
  });

  it('restart restores state, receipts and pending reports', async () => {
    const ws = makeWs();
    let s = await serve(ws);
    await attachPair(ws);
    const a = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('one') });
    await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('two') });
    await s.close();
    servers.length = 0;
    expect(readServerInfo(ws)).toBeNull();
    s = await serve(ws);
    const st = await (await fetch(`http://127.0.0.1:${s.port}/state`)).json();
    expect(st.state.revision).toBe(2);
    expect(selectPending(st.state)).toHaveLength(2);
    expect(Object.keys(loadDoc(ws).receipts)).toHaveLength(2);
    const again = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('one') });
    expect(again.out).toMatchObject({ replayed: true, entryId: a.out.entryId, revision: 1 });
    expect(loadDoc(ws).state.entries).toHaveLength(2);
  });

  it('a failed save is not adopted in memory: the same request applies fresh on retry', async () => {
    const ws = makeWs();
    let fail = true;
    const ops: FsOps = {
      ...realFs,
      renameSync: (from, to) => {
        if (fail && to === paths(ws).doc) { fail = false; throw new Error('injected'); }
        return realFs.renameSync(from, to);
      },
    };
    const s = await serve(ws, { fsOps: ops });
    const req = { actor: { sessionId: 'e', role: 'execution' }, requestId: 'r', commands: [{ type: 'submit', scope: {}, payload: { kind: 'context', text: 't', refs: [] } }] };
    const r1 = await fetch(`http://127.0.0.1:${s.port}/apply`, { method: 'POST', body: JSON.stringify(req) });
    expect(r1.status).toBe(500);
    expect(loadDoc(ws).state.revision).toBe(0);
    const r2 = await fetch(`http://127.0.0.1:${s.port}/apply`, { method: 'POST', body: JSON.stringify(req) });
    expect(r2.status).toBe(200);
    expect(await r2.json()).toMatchObject({ revision: 1, replayed: false });
    expect(loadDoc(ws).state.revision).toBe(1);
  });

  it('submit spools when the server answers 5xx', async () => {
    const ws = makeWs();
    const ops: FsOps = { ...realFs, renameSync: (from, to) => { if (to === paths(ws).doc) throw new Error('disk full'); return realFs.renameSync(from, to); } };
    await serve(ws, { fsOps: ops });
    const r = await cli(['submit', '-', '--as', 'execution', '--session', 'e', '--workspace', ws], { stdin: ctx('x') });
    expect(r.code).toBe(0);
    expect(r.out.spooled).toBe(true);
    expect(r.out.reason).toContain('500');
    expect(spoolList(ws)).toHaveLength(1);
  });

  it('spools while the server is down; sync replays exactly once', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    await attachPair(ws);
    const sp = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('offline one') });
    expect(sp.code).toBe(0);
    expect(sp.out).toMatchObject({ spooled: true });
    await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('offline one') }); // same id: same file
    // A stale server.json from a killed server still counts as unreachable.
    const dead = Number(spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']).stdout.toString());
    fs.writeFileSync(paths(ws).server, JSON.stringify({ port: 1, pid: dead, startedAt: 'x' }));
    const sp2 = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('offline two') });
    expect(sp2.out.spooled).toBe(true);
    expect(spoolList(ws)).toHaveLength(2);
    // Sync without a server keeps everything.
    const noServer = await cli(['sync', '--workspace', ws]);
    expect(noServer.out).toMatchObject({ replayed: 0, remaining: 2 });

    const s = await serve(ws);
    const st0 = await (await fetch(`http://127.0.0.1:${s.port}/state`)).json();
    expect(st0.spool).toBe(2);
    const sync = await cli(['sync', '--workspace', ws]);
    expect(sync.out).toEqual({ replayed: 2, remaining: 0, errors: [] });
    const resync = await cli(['sync', '--workspace', ws]);
    expect(resync.out).toEqual({ replayed: 0, remaining: 0, errors: [] });
    const texts = loadDoc(ws).state.entries.map((e) => (e.data as any).payload.text);
    expect(texts).toEqual(['offline one', 'offline two']); // oldest first, once each
  });

  it('sync deletes a spooled request the server already has (200 replayed) and keeps a 409 conflict', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    await attachPair(ws);
    await cli(['submit', '-', '--session', 'ex', '--request-id', 'same', '--workspace', ws], { stdin: ctx('A') });
    await cli(['submit', '-', '--session', 'ex', '--request-id', 'clash', '--workspace', ws], { stdin: ctx('B') });
    await serve(ws);
    // A successful submit first lands live, then replays the spool (SPEC §4.2 "next successful report"):
    // live 'clash' (different payload) lands; the spooled 'same' replays (deleted); the spooled 'clash' is a 409 and stays.
    const live = await cli(['submit', '-', '--session', 'ex', '--request-id', 'clash', '--workspace', ws], { stdin: ctx('different') });
    expect(live.out).toMatchObject({ spooled: false, spoolReplayed: 1, spoolRemaining: 1 });
    const again = await cli(['submit', '-', '--session', 'ex', '--request-id', 'same', '--workspace', ws], { stdin: ctx('A') });
    expect(again.out.replayed).toBe(true);
    const sync = await cli(['sync', '--workspace', ws]);
    expect(sync.out.replayed).toBe(0);
    expect(sync.out.remaining).toBe(1);
    expect(sync.out.errors).toHaveLength(1);
    expect(sync.out.errors[0]).toMatchObject({ requestId: 'clash', code: 'conflict' });
    expect(loadDoc(ws).state.entries).toHaveLength(2);
  });

  it('apply needs the server', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    await attachPair(ws);
    const r = await cli(['apply', '-', '--session', 'tm', '--workspace', ws], { stdin: JSON.stringify({ expectedRevision: 0, commands: [{ type: 'ack', reportId: 'x', disposition: 'recorded', summary: 's' }] }) });
    expect(r.code).toBe(1);
    expect(r.err.error.code).toBe('server_unavailable');
    expect(spoolList(ws)).toHaveLength(0);
  });

  it('prompt renders from workspace.json without a server', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    const r = await cli(['prompt', 'tree-manager', '--workspace', ws]);
    expect(r.code).toBe(0);
    expect(r.out.prompt).toContain(paths(ws).workspace);
    const t = await cli(['prompt', 'tree-manager', '--text', '--workspace', ws]);
    expect(t.rawOut.startsWith('{')).toBe(false);
    expect((await cli(['prompt', 'janitor', '--workspace', ws])).code).toBe(1);
  });
});

describe('static UI', () => {
  it('serves dist/ with content types and rejects traversal', async () => {
    const base = fs.mkdtempSync(path.join(SCRATCH, 'static-'));
    const dist = path.join(base, 'dist');
    fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>ui</title>');
    fs.writeFileSync(path.join(dist, 'assets', 'app.js'), 'console.log(1)');
    fs.writeFileSync(path.join(dist, 'assets', 'app.css'), 'body{}');
    fs.mkdirSync(path.join(base, 'dist-secret'));
    fs.writeFileSync(path.join(base, 'dist-secret', 'secret.txt'), 'SECRET');
    fs.symlinkSync(path.join(base, 'dist-secret', 'secret.txt'), path.join(dist, 'link.txt'));
    const ws = makeWs();
    const s = await serve(ws, { distDir: dist });

    const index = await raw(s.port, '/');
    expect(index.status).toBe(200);
    expect(index.headers['content-type']).toContain('text/html');
    expect((await raw(s.port, '/assets/app.js')).headers['content-type']).toContain('text/javascript');
    expect((await raw(s.port, '/assets/app.css')).headers['content-type']).toContain('text/css');
    expect((await raw(s.port, '/assets/app.js', 'HEAD')).status).toBe(200);

    for (const p of ['/../dist-secret/secret.txt', '/..%2fdist-secret%2fsecret.txt', '/%2e%2e/dist-secret/secret.txt', '/assets/..%5c..%5cdist-secret%5csecret.txt']) {
      const r = await raw(s.port, p);
      expect(r.status, p).toBe(403);
      expect(r.body).not.toContain('SECRET');
    }
    const link = await raw(s.port, '/link.txt');
    expect(link.status).toBe(404);
    expect(link.body).not.toContain('SECRET');
    expect((await raw(s.port, '/%E0%A4%A')).status).toBe(400);
    expect((await raw(s.port, '/missing.js')).status).toBe(404);
    expect((await raw(s.port, '/', 'DELETE')).status).toBe(405);
  });

  it('says the UI is not built when dist/ is absent', async () => {
    const ws = makeWs();
    const s = await serve(ws, { distDir: path.join(ws, 'no-dist') });
    const r = await raw(s.port, '/');
    expect(r.status).toBe(503);
  });
});

describe('processes', () => {
  it('bin/org resolves the workspace from the caller cwd (ancestor search)', () => {
    const ws = makeWs();
    const init = spawnSync(path.join(ROOT, 'bin/org'), ['init'], { cwd: ws, encoding: 'utf8', env: { ...process.env, ORG_WORKSPACE: '' } });
    expect(init.status).toBe(0);
    expect(JSON.parse(init.stdout).workspace).toBe(fs.realpathSync(ws));
    const sub = path.join(ws, 'a', 'b');
    fs.mkdirSync(sub, { recursive: true });
    const read = spawnSync(path.join(ROOT, 'bin/org'), ['read'], { cwd: sub, encoding: 'utf8', env: { ...process.env, ORG_WORKSPACE: '' } });
    expect(read.status).toBe(0);
    expect(JSON.parse(read.stdout).revision).toBe(0);
    const bad = spawnSync(path.join(ROOT, 'bin/org'), ['nope'], { cwd: sub, encoding: 'utf8' });
    expect(bad.status).toBe(1);
    expect(JSON.parse(bad.stderr).error.code).toBe('invalid');
  }, 30000);

  it('server child process writes server.json, a second one exits non-zero, SIGTERM cleans up', async () => {
    const ws = makeWs();
    const tsx = path.join(ROOT, 'node_modules/.bin/tsx');
    const child = spawn(tsx, [path.join(ROOT, 'src/shell/server.ts'), '--workspace', ws, '--port', '0'], { stdio: 'pipe' });
    try {
      const deadline = Date.now() + 20000;
      while (!readServerInfo(ws) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
      const info = readServerInfo(ws)!;
      expect(info).toBeTruthy();
      expect((await fetch(`http://127.0.0.1:${info.port}/state`)).status).toBe(200);
      const second = spawnSync(tsx, [path.join(ROOT, 'src/shell/server.ts'), '--workspace', ws, '--port', '0'], { encoding: 'utf8', timeout: 20000 });
      expect(second.status).not.toBe(0);
      expect(second.stderr).toContain('locked');
      process.kill(info.pid, 'SIGTERM');
      const exited = new Promise<number | null>((r) => child.on('exit', (c) => r(c)));
      const code = await Promise.race([exited, new Promise<null>((r) => setTimeout(() => r(null), 10000))]);
      expect(code).toBe(0);
      expect(fs.existsSync(paths(ws).server)).toBe(false);
      expect(fs.existsSync(paths(ws).lock)).toBe(false);
    } finally {
      child.kill('SIGKILL');
    }
  }, 60000);
});

describe('session default from Claude Code env', () => {
  it('submit uses CLAUDE_CODE_SESSION_ID when --session is absent; binding --role ignores it', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    await attachPair(ws);
    const r = await cli(['submit', '-', '--workspace', ws], { stdin: ctx('from env'), env: { CLAUDE_CODE_SESSION_ID: 'ex' } });
    expect(r.code).toBe(0);
    expect(r.out.spooled).toBe(true);
    const b = await cli(['binding', '--role', 'tree-manager', '--workspace', ws], { env: { CLAUDE_CODE_SESSION_ID: 'ex' } });
    expect(b.out.role).toBe('tree-manager');
    const none = await cli(['submit', '-', '--workspace', ws], { stdin: ctx('x') });
    expect(none.code).toBe(1);
  });
});
