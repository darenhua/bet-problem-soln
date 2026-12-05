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
    expect(fs.readFileSync(paths(ws2).lock, 'utf8')).toMatch(new RegExp(`^${process.pid} [0-9a-f]{16}$`));
    await s.close();
    expect(fs.existsSync(paths(ws2).lock)).toBe(false);
    expect(fs.existsSync(paths(ws2).server)).toBe(false);
  });

  it('stale-lock race: a server that judged the lock stale cannot move the winner\'s fresh lock; release is owner-only', () => {
    const ws = makeWs();
    initWorkspace(ws);
    const lock = paths(ws).lock;
    const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']).stdout.toString();
    fs.writeFileSync(lock, dead);
    let winnerRelease: (() => void) | undefined;
    // The loser sees the dead pid; before it moves the lock away, the winner takes over.
    expect(() => acquireLock(ws, { afterStaleCheck: (seen) => {
      expect(seen).toBe(dead);
      winnerRelease = acquireLock(ws);
    } })).toThrow(ShellError);
    const winnerContent = fs.readFileSync(lock, 'utf8');
    expect(winnerContent).toMatch(new RegExp(`^${process.pid} [0-9a-f]{16}$`));
    expect(fs.readdirSync(paths(ws).dir).filter((n) => n.includes('.stale-'))).toEqual([]);
    // The winner holds the lock: a fresh attempt is refused.
    expect(() => acquireLock(ws)).toThrow(/holds/);

    // release() removes only its own lock: a foreign lock (same pid, other token) survives.
    fs.writeFileSync(lock, `${process.pid} 0000000000000000`);
    winnerRelease!();
    expect(fs.readFileSync(lock, 'utf8')).toBe(`${process.pid} 0000000000000000`);
    fs.unlinkSync(lock);

    // Two takeovers of the same stale lock in sequence: the second sees a live holder.
    fs.writeFileSync(lock, dead);
    const a = acquireLock(ws);
    expect(() => acquireLock(ws)).toThrow(/holds/);
    a();
    expect(fs.existsSync(lock)).toBe(false);
  });

  it('concurrent processes taking over one stale lock: exactly one wins', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']).stdout.toString();
    fs.writeFileSync(paths(ws).lock, dead);
    const script = `
      import { acquireLock } from ${JSON.stringify(path.join(ROOT, 'src/shell/json.ts'))};
      const go = Number(process.argv[2]);
      while (Date.now() < go) {}
      try {
        const r = acquireLock(process.argv[1]);
        process.stdout.write('won');
        // Hold the lock until the parent has every other result (it closes our stdin).
        process.stdin.on('end', () => { r(); process.exit(0); });
        process.stdin.resume();
      } catch (e) { process.stdout.write('lost:' + e.code); process.exit(0); }
    `;
    const tsx = path.join(ROOT, 'node_modules/.bin/tsx');
    const go = Date.now() + 1500;
    const children = Array.from({ length: 4 }, () => spawn(tsx, ['--input-type=module', '-e', script, ws, String(go)], { cwd: ROOT }));
    const got: string[] = children.map(() => '');
    const releaseAll = () => { if (got.every((o) => o.length > 0)) for (const c of children) c.stdin.end(); };
    const outs = await Promise.all(children.map((c, i) => new Promise<string>((resolve) => {
      c.stdout.on('data', (d) => { got[i] += d; releaseAll(); });
      c.on('close', () => resolve(got[i]));
    })));
    expect(outs.filter((o) => o === 'won')).toHaveLength(1);
    expect(outs.filter((o) => o === 'lost:locked')).toHaveLength(3);
    expect(fs.existsSync(paths(ws).lock)).toBe(false); // the winner released its own lock; no loser deleted it early
  }, 20000);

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

  it('the spool is ordered by a stable key: re-spooling an id keeps its place; legacy bare files still read', () => {
    const ws = makeWs();
    initWorkspace(ws);
    const req = (requestId: string) => ({ actor: { sessionId: 's', role: 'execution' as const }, requestId, commands: [{ type: 'submit' as const, scope: {}, payload: { kind: 'context' as const, text: requestId, refs: [] } }] });
    // A legacy file written before the envelope: a bare ApplyRequest, oldest by mtime.
    const legacy = path.join(paths(ws).pending, 'legacy.json');
    fs.writeFileSync(legacy, JSON.stringify(req('legacy')));
    const past = new Date(Date.now() - 60_000);
    fs.utimesSync(legacy, past, past);
    const t = new Date();
    spoolWrite(ws, req('a'), t);
    spoolWrite(ws, req('b'), t); // same clock: still after a
    spoolWrite(ws, req('c'), t);
    const order = () => spoolList(ws).map((i) => i.request!.requestId);
    expect(order()).toEqual(['legacy', 'a', 'b', 'c']);
    // Re-spool a (and touch its mtime into the future): it keeps its place.
    spoolWrite(ws, req('a'), new Date(Date.now() + 60_000));
    const future = new Date(Date.now() + 120_000);
    fs.utimesSync(path.join(paths(ws).pending, 'a.json'), future, future);
    spoolWrite(ws, req('legacy'));
    expect(order()).toEqual(['legacy', 'a', 'b', 'c']);
    const env = JSON.parse(fs.readFileSync(path.join(paths(ws).pending, 'b.json'), 'utf8'));
    expect(env).toMatchObject({ spooledAt: t.toISOString(), request: { requestId: 'b' } });
    expect(Number.isSafeInteger(env.seq)).toBe(true);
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

  it('GET /state carries workspace, spool and instance; 304 only with the same instance, revision and spool', async () => {
    const ws = makeWs();
    let s = await serve(ws);
    const r0 = await fetch(`http://127.0.0.1:${s.port}/state`);
    const body = await r0.json();
    expect(body).toMatchObject({ spool: 0, workspace: paths(ws).workspace });
    expect(body.state.revision).toBe(0);
    expect(body.instance).toMatch(/^[0-9a-f]{16}$/);
    expect(body.instance).toBe(s.instance);
    expect(body.orgBin).toBe(path.join(ROOT, 'bin/org'));
    const st = (q: string) => fetch(`http://127.0.0.1:${s.port}/state?${q}`).then((r) => r.status);
    const inst = body.instance as string;
    expect(await st(`since=0&spool=0&instance=${inst}`)).toBe(304);
    expect(await st('since=0&spool=0')).toBe(200); // no instance: always 200
    expect(await st('since=0')).toBe(200);
    expect(await st('since=0&spool=0&instance=deadbeefdeadbeef')).toBe(200); // another instance
    expect(await st(`since=0&spool=0&instance=`)).toBe(200);
    expect(await st(`since=0&spool=1&instance=${inst}`)).toBe(200); // spool changed
    await cli(['submit', '-', '--as', 'execution', '--session', 'e', '--workspace', ws], { stdin: ctx('x') });
    const r1 = await fetch(`http://127.0.0.1:${s.port}/state?since=0&spool=0&instance=${inst}`);
    expect(r1.status).toBe(200);
    expect((await r1.json()).state.revision).toBe(1);
    expect(await st(`since=1&spool=0&instance=${inst}`)).toBe(304);
    // After a restart the old instance id no longer 304s, though revision and spool match.
    await s.close();
    servers.length = 0;
    s = await serve(ws);
    expect(await st(`since=1&spool=0&instance=${inst}`)).toBe(200);
    const fresh = await (await fetch(`http://127.0.0.1:${s.port}/state`)).json();
    expect(fresh.instance).not.toBe(inst);
    expect(await st(`since=1&spool=0&instance=${fresh.instance}`)).toBe(304);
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

  it('§4.2 with the server unreachable and the spool unwritable, submit exits 1 with an actionable spool_failed error', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    await attachPair(ws);
    // pending/ is a file, so the spool directory cannot be created or written.
    fs.rmSync(paths(ws).pending, { recursive: true, force: true });
    fs.writeFileSync(paths(ws).pending, 'not a directory');
    const r = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('nowhere to go') });
    expect(r.code).toBe(1);
    expect(r.rawOut).toBe('');
    expect(r.err.error.code).toBe('spool_failed');
    expect(r.err.error.message).toMatch(/server unreachable/);
    expect(r.err.error.message).toMatch(/could not be spooled/);
    expect(r.err.error.message).toMatch(/Retry the same command; it is idempotent/);
    expect(loadDoc(ws).state.entries).toEqual([]);
  });

  it('a live submit replays older spooled reports first, so it commits last', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    await attachPair(ws);
    const ts = (stateId: string, at: string) => JSON.stringify({ kind: 'ticket_state', before: null, after: { id: 'DRE-1', stateId, name: stateId, type: 'started', updatedAt: at } });
    expect((await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ts('todo', 't1') })).out.spooled).toBe(true);
    expect((await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ts('doing', 't2') })).out.spooled).toBe(true);
    await serve(ws);
    const live = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ts('done', 't3') });
    expect(live.code).toBe(0);
    expect(live.out).toMatchObject({ spooled: false, replayed: false, revision: 3, spoolReplayed: 2, spoolRemaining: 0 });
    const entries = loadDoc(ws).state.entries;
    expect(entries.map((e) => (e.data as any).payload.after.stateId)).toEqual(['todo', 'doing', 'done']);
    expect(entries.at(-1)!.id).toBe(live.out.entryId);
  });

  it('a submit whose request is already spooled takes its result from the replay, not a second post', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    await attachPair(ws);
    const first = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('same') });
    expect(first.out.spooled).toBe(true);
    await serve(ws);
    const again = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('same') });
    expect(again.out).toMatchObject({ spooled: false, replayed: false, revision: 1, spoolReplayed: 1, spoolRemaining: 0, requestId: first.out.requestId });
    expect(loadDoc(ws).state.entries).toHaveLength(1);
  });

  it('a spooled request that lands during replay is reported as landed even if a later item stops the replay', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    await attachPair(ws);
    const first = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('same') });
    await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('later') });
    let saves = 0;
    const ops: FsOps = { ...realFs, renameSync: (from, to) => { if (to === paths(ws).doc && ++saves > 1) throw new Error('disk full'); return realFs.renameSync(from, to); } };
    await serve(ws, { fsOps: ops });
    const again = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('same') });
    expect(again.out).toMatchObject({ spooled: false, replayed: false, revision: 1, spoolReplayed: 1, spoolRemaining: 1, requestId: first.out.requestId });
    expect(spoolList(ws).map((i) => (i.request!.commands[0] as any).payload.text)).toEqual(['later']);
  });

  it('with the server unreachable, a submit is spooled behind the older reports', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    await attachPair(ws);
    await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('one') });
    await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('two') });
    const three = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('three') });
    expect(three.out).toMatchObject({ spooled: true, spoolReplayed: 0, spoolRemaining: 3 });
    expect(spoolList(ws).map((i) => (i.request!.commands[0] as any).payload.text)).toEqual(['one', 'two', 'three']);
    // Re-spooling "one" does not move it behind "three".
    await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('one') });
    expect(spoolList(ws).map((i) => (i.request!.commands[0] as any).payload.text)).toEqual(['one', 'two', 'three']);
    await serve(ws);
    expect((await cli(['sync', '--workspace', ws])).out).toEqual({ replayed: 3, remaining: 0, errors: [] });
    expect(loadDoc(ws).state.entries.map((e) => (e.data as any).payload.text)).toEqual(['one', 'two', 'three']);
  });

  it('sync moves a 4xx-rejected request to pending/rejected/ and goes on; a 200 replayed is deleted', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    await attachPair(ws);
    await cli(['submit', '-', '--session', 'ex', '--request-id', 'clash', '--workspace', ws], { stdin: ctx('B') });
    await cli(['submit', '-', '--session', 'ex', '--request-id', 'same', '--workspace', ws], { stdin: ctx('A') });
    await cli(['submit', '-', '--session', 'ex', '--request-id', 'after', '--workspace', ws], { stdin: ctx('C') });
    fs.writeFileSync(path.join(paths(ws).pending, 'junk.json'), '{ not json');
    const s = await serve(ws);
    // The server already has 'same' (200 replayed) and a different payload under 'clash' (409).
    const post = (requestId: string, text: string) => fetch(`http://127.0.0.1:${s.port}/apply`, { method: 'POST', body: JSON.stringify({ actor: { sessionId: 'ex', role: 'execution' }, requestId, commands: [{ type: 'submit', scope: {}, payload: { kind: 'context', text, refs: [] } }] }) });
    expect((await post('clash', 'different')).status).toBe(200);
    expect((await post('same', 'A')).status).toBe(200);
    const sync = await cli(['sync', '--workspace', ws]);
    expect(sync.out).toMatchObject({ replayed: 2, remaining: 0 });
    expect(sync.out.unreachable).toBeUndefined();
    expect(sync.out.errors).toHaveLength(2);
    const clash = sync.out.errors.find((e: any) => e.requestId === 'clash');
    expect(clash).toMatchObject({ code: 'conflict', status: 409, rejected: path.join(paths(ws).pending, 'rejected', 'clash.json') });
    expect(JSON.parse(fs.readFileSync(clash.rejected, 'utf8'))).toMatchObject({ status: 409, error: { code: 'conflict' }, original: { request: { requestId: 'clash' } } });
    expect(sync.out.errors.find((e: any) => e.file.endsWith('junk.json'))).toMatchObject({ code: 'invalid' });
    expect(fs.existsSync(path.join(paths(ws).pending, 'rejected', 'junk.json'))).toBe(true);
    expect(loadDoc(ws).state.entries.map((e) => (e.data as any).payload.text)).toEqual(['different', 'A', 'C']);
    expect((await (await fetch(`http://127.0.0.1:${s.port}/state`)).json()).spool).toBe(0);
    expect((await cli(['sync', '--workspace', ws])).out).toEqual({ replayed: 0, remaining: 0, errors: [] });
  });

  it('sync stops at a 5xx and keeps that request and the ones after it', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    await attachPair(ws);
    await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('one') });
    await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('two') });
    const ops: FsOps = { ...realFs, renameSync: (from, to) => { if (to === paths(ws).doc) throw new Error('disk full'); return realFs.renameSync(from, to); } };
    await serve(ws, { fsOps: ops });
    const sync = await cli(['sync', '--workspace', ws]);
    expect(sync.out).toMatchObject({ replayed: 0, remaining: 2 });
    expect(sync.out.unreachable).toContain('500');
    expect(sync.out.errors).toHaveLength(1);
    expect(sync.out.errors[0]).toMatchObject({ status: 500, code: 'internal' });
    expect(fs.existsSync(path.join(paths(ws).pending, 'rejected'))).toBe(false);
  });

  it('a body over the limit gets a 413 the client actually receives, and submit does not spool it', async () => {
    const ws = makeWs();
    const s = await serve(ws);
    const big = 'x'.repeat(8 * 1024 * 1024 + 1024);
    for (let i = 0; i < 3; i++) {
      const r = await fetch(`http://127.0.0.1:${s.port}/apply`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: big });
      expect(r.status).toBe(413);
      expect((await r.json()).error.code).toBe('too_large');
    }
    for (let i = 0; i < 3; i++) {
      const r = await cli(['submit', '-', '--as', 'execution', '--session', 'e', '--workspace', ws], { stdin: ctx(big) });
      expect(r.code).toBe(1);
      expect(r.err.error.code).toBe('too_large');
    }
    expect(spoolList(ws)).toHaveLength(0);
    // The server still works afterwards.
    expect((await cli(['submit', '-', '--as', 'execution', '--session', 'e', '--workspace', ws], { stdin: ctx('small') })).out.spooled).toBe(false);
  }, 30000);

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

  it("a prompt's commands work for a workspace that is not the repo, from any cwd", async () => {
    const ws = makeWs();
    initWorkspace(ws);
    const t = await cli(['prompt', 'tree-manager', '--text', '--workspace', ws]);
    const line = t.rawOut.split('\n').find((l: string) => l.startsWith('Read state: '))!;
    const command = /^Read state: (.*?) \(or read/.exec(line)![1]!;
    expect(command).toBe(`${path.join(ROOT, 'bin/org')} read --workspace ${paths(ws).workspace}`);
    const ran = spawnSync('sh', ['-c', command], { cwd: SCRATCH, encoding: 'utf8', timeout: 20000 });
    expect(ran.status).toBe(0);
    expect(JSON.parse(ran.stdout).revision).toBe(0);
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

describe('replay-first never hides what it persisted or rejected', () => {
  it('a live 4xx after replay-first exits 1 with the spool facts in details', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    await attachPair(ws);
    await cli(['submit', '-', '--session', 'ex', '--request-id', 'clash', '--workspace', ws], { stdin: ctx('B') });
    await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('older') });
    const s = await serve(ws);
    // A different payload under 'clash' is already applied, so its replay is a 409 and moves to rejected/.
    await fetch(`http://127.0.0.1:${s.port}/apply`, { method: 'POST', body: JSON.stringify({ actor: { sessionId: 'ex', role: 'execution' }, requestId: 'clash', commands: [{ type: 'submit', scope: {}, payload: { kind: 'context', text: 'different', refs: [] } }] }) });
    const r = await cli(['submit', '-', '--session', 'ex', '--scope', '{"betId":"B-x"}', '--workspace', ws], { stdin: ctx('live') });
    expect(r.code).toBe(1);
    expect(r.rawOut).toBe('');
    expect(r.err.error.code).toBe('not_found');
    const older = loadDoc(ws).state.entries.find((e) => (e.data as any).payload.text === 'older')!;
    const details: string[] = r.err.error.details;
    expect(details).toContain('spoolReplayed: 1');
    expect(details).toContain('spoolRemaining: 0');
    expect(details).toContain(`spoolEntryIds: ${JSON.stringify([older.id])}`);
    const errs = JSON.parse(details.find((d) => d.startsWith('spoolErrors: '))!.slice('spoolErrors: '.length));
    expect(errs).toEqual([expect.objectContaining({ requestId: 'clash', code: 'conflict', status: 409, rejected: path.join(paths(ws).pending, 'rejected', 'clash.json') })]);
  });

  it('a live success and a 5xx-stopped replay both report spoolEntryIds and spoolErrors', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    await attachPair(ws);
    await cli(['submit', '-', '--session', 'ex', '--request-id', 'bad', '--scope', '{"betId":"B-x"}', '--workspace', ws], { stdin: ctx('rejected one') });
    await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('one') });
    await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('two') });
    let saves = 0;
    const ops: FsOps = { ...realFs, renameSync: (from, to) => { if (to === paths(ws).doc && ++saves > 1) throw new Error('disk full'); return realFs.renameSync(from, to); } };
    await serve(ws, { fsOps: ops });
    const r = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('live') });
    expect(r.code).toBe(0);
    const one = loadDoc(ws).state.entries[0]!;
    expect(r.out).toMatchObject({ spooled: true, spoolReplayed: 1, spoolRemaining: 2, spoolEntryIds: [one.id] });
    expect(r.out.reason).toMatch(/^server error 500: /);
    expect(r.out.spoolErrors).toEqual([
      expect.objectContaining({ requestId: 'bad', code: 'not_found', status: 404, rejected: expect.stringContaining('rejected') }),
      expect.objectContaining({ code: 'internal', status: 500 }),
    ]);
    expect(r.out.spoolErrors[1].rejected).toBeUndefined();
  });

  it('no spoolErrors key when the replay had none', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    await attachPair(ws);
    await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('one') });
    await serve(ws);
    const r = await cli(['submit', '-', '--session', 'ex', '--workspace', ws], { stdin: ctx('two') });
    expect(r.out).toMatchObject({ spooled: false, spoolReplayed: 1, spoolRemaining: 0 });
    expect(r.out.spoolEntryIds).toHaveLength(1);
    expect('spoolErrors' in r.out).toBe(false);
  });
});

describe('strict flags', () => {
  it('refuses a flag the command does not read, before touching any workspace', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    for (const [argv, msg] of [
      [['read', '--nonsense', 'x'], 'unknown flag --nonsense for read'],
      [['read', '--worksapce', ws], 'unknown flag --worksapce for read'],
      [['pending', '--session', 's'], 'unknown flag --session for pending'],
      [['read', '--force'], 'unknown flag --force for read'],
      [['submit', '-', '--sesion', 'ex'], 'unknown flag --sesion for submit'],
      [['sync', '--bogus'], 'unknown flag --bogus for sync'],
      [['prompt', 'tree-manager', '--role', 'x'], 'unknown flag --role for prompt'],
    ] as const) {
      const r = await cli([...argv, '--workspace', ws]);
      expect(r.code, argv.join(' ')).toBe(1);
      expect(r.err).toEqual({ error: { code: 'invalid', message: msg, details: [] } });
      expect(r.rawOut).toBe('');
    }
    // A value flag with no value is still reported (after the unknown-flag check).
    expect((await cli(['read', '--workspace'])).err.error.message).toBe('--workspace needs a value');
  });

  it('accepts what each command reads', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    expect((await cli(['read', '--workspace', ws])).code).toBe(0);
    expect((await cli(['pending', `--workspace=${ws}`])).code).toBe(0);
    expect((await cli(['prompt', 'tree-manager', '--purpose', 'reconcile', '--text', '--workspace', ws])).code).toBe(0);
    expect((await cli(['attach', 'tree-manager', '--session', 'tm', '--force', '--workspace', ws])).code).toBe(0);
    expect((await cli(['binding', '--role', 'tree-manager', '--workspace', ws])).code).toBe(0);
    expect((await cli(['sync', '--workspace', ws])).code).toBe(0);
    expect((await cli(['read', '--help'])).code).toBe(0);
  });
});

describe('write-time single writer', () => {
  const req = (requestId: string) => ({ actor: { sessionId: 'e', role: 'execution' }, requestId, commands: [{ type: 'submit', scope: {}, payload: { kind: 'context', text: requestId, refs: [] } }] });
  const post = (port: number, body: unknown) => fetch(`http://127.0.0.1:${port}/apply`, { method: 'POST', body: JSON.stringify(body) });

  it('the lock file removed under a running server: the next apply is refused with 500 lock_lost, nothing persisted', async () => {
    const ws = makeWs();
    const lost: string[] = [];
    const s = await serve(ws, { onLockLost: (m) => lost.push(m) });
    expect((await post(s.port, req('a'))).status).toBe(200);
    const before = fs.readFileSync(paths(ws).doc, 'utf8');
    fs.unlinkSync(paths(ws).lock);
    const r = await post(s.port, req('b'));
    expect(r.status).toBe(500);
    expect((await r.json()).error.code).toBe('lock_lost');
    expect(fs.readFileSync(paths(ws).doc, 'utf8')).toBe(before);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(lost).toHaveLength(1);
    // Another server's lock in its place: still refused (and reported once).
    fs.writeFileSync(paths(ws).lock, `${process.pid} 0123456789abcdef`);
    expect((await post(s.port, req('c'))).status).toBe(500);
    expect(lost).toHaveLength(1);
    expect(loadDoc(ws).state.revision).toBe(1);
    // A replayed request writes nothing, so it still answers.
    expect((await post(s.port, req('a'))).status).toBe(200);
  });

  it('three servers racing for one stale lock: at most one of them can write', async () => {
    const ws = makeWs();
    initWorkspace(ws);
    const lock = paths(ws).lock;
    const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']).stdout.toString();
    fs.writeFileSync(lock, dead);
    // A judges the dead lock stale; server B takes it over; A renames B's lock aside; server C acquires before
    // A puts it back. startServer reaches acquireLock synchronously, so B and C hold their acquisitions here.
    const started: Promise<RunningServer>[] = [];
    const start = () => started.push(startServer({ workspace: ws, port: 0, onLockLost: () => {} }).then((s) => { servers.push(s); return s; }));
    const realRename = fs.renameSync;
    try {
      expect(() => acquireLock(ws, { afterStaleCheck: () => {
        start(); // B
        (fs as any).renameSync = (x: string, y: string) => {
          realRename(x, y);
          (fs as any).renameSync = realRename;
          start(); // C
        };
      } })).toThrow(ShellError);
    } finally {
      (fs as any).renameSync = realRename;
    }
    const running = await Promise.all(started);
    expect(running).toHaveLength(2); // the acquire-time check alone lets both B and C start
    const statuses = await Promise.all(running.map(async (s, i) => (await post(s.port, req(`w${i}`))).status));
    expect(statuses.filter((x) => x === 200).length).toBeLessThanOrEqual(1);
    expect(statuses.filter((x) => x === 200)).toHaveLength(1); // the one whose content is in server.lock
    expect(loadDoc(ws).state.revision).toBe(1);
  });

  it('a filesystem without hard links: the lock falls back to an exclusive create with the full content', () => {
    for (const code of ['EPERM', 'ENOTSUP', 'EXDEV', 'ENOSYS']) {
      const ws = makeWs();
      const link = () => { const e: NodeJS.ErrnoException = new Error(`${code}: link`); e.code = code; throw e; };
      const l = acquireLock(ws, { link });
      expect(fs.readFileSync(paths(ws).lock, 'utf8')).toBe(l.content);
      expect(l.held()).toBe(true);
      expect(fs.readdirSync(paths(ws).dir).filter((n) => n.includes('.new-'))).toEqual([]);
      expect(() => acquireLock(ws, { link })).toThrow(/holds/);
      l();
      expect(fs.existsSync(paths(ws).lock)).toBe(false);
      expect(l.held()).toBe(false);
    }
    // Any other link error is not swallowed.
    const ws = makeWs();
    expect(() => acquireLock(ws, { link: () => { const e: NodeJS.ErrnoException = new Error('EIO'); e.code = 'EIO'; throw e; } })).toThrow(/EIO/);
  });

  it('an empty or unparseable lock younger than 10 s is live; an old one is stale', () => {
    const ws = makeWs();
    initWorkspace(ws);
    const lock = paths(ws).lock;
    for (const text of ['', '123 ab', 'garbage']) {
      fs.writeFileSync(lock, text);
      expect(() => acquireLock(ws), JSON.stringify(text)).toThrow(/empty or unreadable/);
      expect(fs.readFileSync(lock, 'utf8')).toBe(text);
    }
    const old = new Date(Date.now() - 11_000);
    fs.utimesSync(lock, old, old);
    const l = acquireLock(ws);
    expect(fs.readFileSync(lock, 'utf8')).toBe(l.content);
    l();
  });
});
