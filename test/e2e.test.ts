// Phase 07 — complete smoke run through the real server + CLI, five manually-bound sessions (fixture IDs only):
// seed → concurrent bets → prototype/specification → ticket event → run → results → review → tree diff → next-bet context.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runCli } from '../src/shell/cli';
import { initWorkspace, loadDoc } from '../src/shell/json';
import { startServer, type RunningServer } from '../src/shell/server';
import { renderStartPrompt, selectBetView, selectBets, selectDiff, selectPending, selectTree } from '../src/core/select';
import type { Bet, Deliverable, ProblemNode, Report, State } from '../src/core/types';

const SCRATCH = process.env.ORG_TEST_TMP ?? '/tmp/claude-1000/s/604217136707/scratchpad';
const ws = fs.mkdtempSync(path.join(SCRATCH, 'e2e-'));
let server: RunningServer | null = null;
afterAll(async () => { await server?.close(); });

async function org(argv: string[], stdin?: unknown, env: Record<string, string> = {}) {
  let out = '';
  let err = '';
  const code = await runCli([...argv, '--workspace', ws], {
    cwd: ws, env, readStdin: async () => (stdin === undefined ? '' : JSON.stringify(stdin)),
    out: t => { out += t; }, err: t => { err += t; },
  });
  const parse = (t: string) => { try { return JSON.parse(t); } catch { return t; } };
  return { code, out: parse(out), err: parse(err) };
}
const state = (): State => loadDoc(ws).state;
const ok = async (argv: string[], stdin?: unknown, env?: Record<string, string>) => {
  const r = await org(argv, stdin, env);
  if (r.code !== 0) throw new Error(`org ${argv.join(' ')} failed: ${JSON.stringify(r.err)}`);
  return r.out;
};
/** Tree-manager batch at the current revision. */
const apply = (commands: unknown[]) => ok(['apply', '-', '--session', 'tm'], { expectedRevision: state().revision, commands });
const submit = (session: string, report: Report, extra: string[] = []) => ok(['submit', '-', '--session', session, ...extra], report);

const node = (id: string, parentId: string | null, kind: ProblemNode['kind'], title: string, extra: Partial<ProblemNode> = {}): ProblemNode => ({
  id, parentId, kind, title, problem: `${title}: obstacle`, rationale: 'why it matters', context: 'BEH/CAP undefined.', candidateSolution: '',
  dependsOnIds: [], criterion: `${title} criterion`, verificationScope: 'fixture pilot', stage: 'framed', evidenceIds: [], ...extra,
});
const protocol = { task: 'Bring a real idea and try the flow.', baseline: 'usual assistant', successCriterion: 'fidelity at least baseline with less effort', questions: [{ id: 'Q1', text: 'What changed?' }], metrics: [{ id: 'M1', name: 'Task time', unit: 'minutes', method: 'timer', criterion: 'less' }] };
const outcomeBet: Bet = { id: 'B-W1', rootId: 'R', targetNodeId: 'R', scopeNodeIds: ['R', 'P1', 'F1'], title: 'Fixture outcome bet', hypothesis: 'Asking consequential questions yields faithful writing with less effort.', protocol, dueAt: null, phase: 'explore', planVersion: 1, startSeq: 0, nextAction: 'recruit a peer', review: null, linearInitiative: null, exploreProject: null, exploreTickets: [], resultsSheetUrl: null, kind: 'outcome', outcome: 'Peer gets faithful writing with less effort.' };
const rows = (betId: string): Deliverable[] => [
  { id: 'D-P', betId, title: '', linearProject: null, spec: { kind: 'person', audience: 'peer with an idea', candidate: '', outreach: 'ask a peer', sessionTime: null }, acceptance: ['participant confirmed'], status: 'exploring', tickets: [], selectedArtifactIds: [], readyEvidenceIds: [] },
  { id: 'D-C', betId, title: '', linearProject: null, spec: { kind: 'communication', understand: 'meaning preserved', feel: 'understood', story: 'before/after', format: 'live demo' }, acceptance: ['peer can explain'], status: 'exploring', tickets: [], selectedArtifactIds: [], readyEvidenceIds: [] },
  { id: 'D-F', betId, title: '', linearProject: null, spec: { kind: 'flow', steps: ['Rant', 'Questions', 'Draft'], solutions: [{ nodeId: 'F1', approach: 'intent brief' }] }, acceptance: ['task completes'], status: 'exploring', tickets: [], selectedArtifactIds: [], readyEvidenceIds: [] },
  { id: 'D-A', betId, title: '', linearProject: null, spec: { kind: 'cta', ask: 'try it on another task', behaviorToObserve: 'actual reuse' }, acceptance: ['ask prepared'], status: 'exploring', tickets: [], selectedArtifactIds: [], readyEvidenceIds: [] },
];
const outputBet: Bet = { id: 'B-O1', rootId: 'R', targetNodeId: 'P1', scopeNodeIds: ['P1', 'F1'], title: 'Fixture question strategies', hypothesis: 'Consequential questions beat generic ones.', protocol: { ...protocol, questions: [], metrics: [] }, dueAt: null, phase: 'explore', planVersion: 1, startSeq: 0, nextAction: 'build comparison', review: null, linearInitiative: null, exploreProject: null, exploreTickets: [], resultsSheetUrl: null, kind: 'output', outputGoal: 'reviewed comparison', supportsDeliverableId: 'D-F' };
const outputRow: Deliverable = { id: 'D-O', betId: 'B-O1', title: '', linearProject: null, spec: { kind: 'artifact', desiredOutput: 'two question variants', approach: 'same rants', format: 'markdown' }, acceptance: ['inputs preserved'], status: 'exploring', tickets: [], selectedArtifactIds: [], readyEvidenceIds: [] };

describe('phase 07: complete loop through server + CLI', () => {
  it('runs the whole loop', async () => {
    initWorkspace(ws);
    server = await startServer({ workspace: ws, port: 0 });

    // Manual attachment of five sessions (what /org-attach does).
    await ok(['attach', 'tree-manager', '--session', 'tm']);
    await ok(['attach', 'bet-manager', 'B-W1', '--session', 'bm']);
    await ok(['attach', 'bet-manager', 'B-O1', '--session', 'bm2']);
    await ok(['attach', 'execution', 'B-W1', 'D-F', '--session', 'ex']);
    await ok(['attach', 'reviewer', 'B-W1', '--session', 'rv']);
    expect((await org(['attach', 'tree-manager', '--session', 'tm-2'])).code).toBe(1); // second manager needs --force

    // 1. Seed (tree manager).
    await apply([
      { type: 'node.put', value: node('R', null, 'goal', 'Turn rants into purposeful writing'), reason: 'seed from rant', sourceIds: [] },
      { type: 'node.put', value: node('P1', 'R', 'subproblem', 'Clarify intent'), reason: 'seed', sourceIds: [] },
      { type: 'node.put', value: node('F1', 'P1', 'flow', 'Rant to intent brief'), reason: 'seed', sourceIds: [] },
      { type: 'node.put', value: node('P2', 'R', 'subproblem', 'Reusable criteria', { stage: 'open' }), reason: 'seed', sourceIds: [] },
    ]);
    expect(selectTree(state()).map(r => r.node.id)).toEqual(['R', 'P1', 'F1', 'P2']);
    const seedSeq = Math.max(...state().entries.map(e => e.seq));

    // 2. Two bet managers propose concurrent bets; the single manager commits both atomically.
    const p1 = await submit('bm', { kind: 'bet_proposal', bet: outcomeBet, deliverables: rows('B-W1'), reason: 'Saturday outcome' });
    const p2 = await submit('bm2', { kind: 'bet_proposal', bet: outputBet, deliverables: [outputRow], reason: 'support the flow row' });
    expect(selectPending(state()).map(e => e.id)).toEqual([p1.entryId, p2.entryId]);
    await apply([
      { type: 'bet.put', value: outcomeBet, reason: 'accepted proposal', sourceIds: [p1.entryId] },
      ...rows('B-W1').map(d => ({ type: 'deliverable.put', value: d, reason: 'initial row', sourceIds: [p1.entryId] })),
      { type: 'bet.put', value: outputBet, reason: 'accepted proposal', sourceIds: [p2.entryId] },
      { type: 'deliverable.put', value: outputRow, reason: 'initial row', sourceIds: [p2.entryId] },
      { type: 'ack', reportId: p1.entryId, disposition: 'applied', summary: 'B-W1 committed' },
      { type: 'ack', reportId: p2.entryId, disposition: 'applied', summary: 'B-O1 committed' },
    ]);
    expect(selectBets(state(), 'active').map(b => b.id).sort()).toEqual(['B-O1', 'B-W1']);
    expect(selectPending(state())).toHaveLength(0);

    // 3. Prototype review from the output bet → artifact + review entries, explicit adoption into D-F, row specified.
    const pr = await submit('bm2', { kind: 'prototype_review', label: 'questions v1', approach: 'consequential vs generic', refs: [{ label: 'proto', uri: 'fixtures/questions-v1.md', version: 'v1' }], observations: 'consequential questions changed the draft', decision: 'accept', nextChange: 'none' });
    await apply([{ type: 'entry.add', scope: { betId: 'B-O1', deliverableId: 'D-O' }, data: { kind: 'artifact', label: 'questions v1', approach: 'consequential vs generic', refs: [{ label: 'proto', uri: 'fixtures/questions-v1.md', version: 'v1' }] } }]);
    const artifactId = state().entries.at(-1)!.id;
    const flowRow = state().deliverables.find(d => d.id === 'D-F')!;
    await apply([
      { type: 'entry.add', scope: { betId: 'B-O1' }, data: { kind: 'artifact_review', artifactId, observations: 'consequential questions changed the draft', decision: 'accept', nextChange: 'none' } },
      { type: 'deliverable.put', value: { ...flowRow, title: 'The rant → questions → draft flow a peer walks', status: 'implementing', linearProject: { id: 'FIXTURE-P1', url: 'https://linear.example/project/fixture-p1', name: 'Intent brief' }, selectedArtifactIds: [artifactId], tickets: [{ id: 'FIXTURE-201', url: 'https://linear.example/FIXTURE-201', title: 'Intent brief prototype', nodeIds: ['F1'] }] }, reason: 'adopt questions v1; ticket created by bet manager', sourceIds: [pr.entryId, artifactId] },
      { type: 'ack', reportId: pr.entryId, disposition: 'applied', summary: 'artifact adopted into D-F' },
    ]);
    expect(state().bets.find(b => b.id === 'B-W1')!.planVersion).toBe(2); // selected artifacts are material design

    // 4. Ticket event, exactly as the messenger mod submits it (dedupe key), delivered twice.
    const ts: Report = { kind: 'ticket_state', before: { id: 'FIXTURE-201', stateId: 'st-started', name: 'In Progress', type: 'started', updatedAt: '2026-12-06T10:00:00Z' }, after: { id: 'FIXTURE-201', stateId: 'st-done', name: 'Done', type: 'completed', updatedAt: '2026-12-06T10:30:00Z' } };
    const key = 'FIXTURE-201:st-started:st-done:2026-12-06T10:30:00Z';
    const t1 = await submit('ex', ts, ['--dedupe', key]);
    const t2 = await submit('ex', ts, ['--dedupe', key, '--request-id', 'notification-repeat']);
    expect(t2.entryId).toBe(t1.entryId);
    let view = selectBetView(state(), 'B-W1')!;
    const ticket = view.deliverables.find(d => d.deliverable.id === 'D-F')!.tickets[0];
    expect(ticket.latest?.type).toBe('completed'); // shown before semantic reconciliation
    expect(ticket.workReportMissing).toBe(true);
    // the session's own work report, via CLAUDE_CODE_SESSION_ID (no --session flag)
    const work = await ok(['submit', '-'], { kind: 'work', ticketIds: ['FIXTURE-201'], accomplished: 'intent brief prototype', artifacts: [{ label: 'brief', uri: 'fixtures/brief.md' }], checks: ['2 fixture rants pass'], discoveries: ['question choice matters more than count'], blockers: [], suggestedNext: 'peer run' } satisfies Report, { CLAUDE_CODE_SESSION_ID: 'ex' });
    view = selectBetView(state(), 'B-W1')!;
    expect(view.deliverables.find(d => d.deliverable.id === 'D-F')!.tickets[0].workReportMissing).toBe(false);
    // Manager reconciles: Done ticket is not a result → no human-outcome promotion.
    const f1 = state().nodes.find(n => n.id === 'F1')!;
    await apply([
      { type: 'node.put', value: { ...f1, stage: 'prototyped', evidenceIds: [artifactId], context: f1.context + ' Prototype v1; question choice matters more than count.' }, reason: 'execution report', sourceIds: [work.entryId] },
      { type: 'ack', reportId: t1.entryId, disposition: 'recorded', summary: 'FIXTURE-201 done (execution evidence only)' },
      { type: 'ack', reportId: work.entryId, disposition: 'applied', summary: 'F1 prototyped' },
    ]);
    expect(state().nodes.find(n => n.id === 'R')!.stage).toBe('framed');

    // 5. Stale write: a report lands while the manager reasons; its write is rejected, the report is kept.
    const base = state().revision;
    const late = await submit('rv', { kind: 'run_request', mode: 'external', participant: 'P-01', context: 'peer session', expectedPlanVersion: 2 });
    const stale = await org(['apply', '-', '--session', 'tm'], { expectedRevision: base, commands: [{ type: 'ack', reportId: late.entryId, disposition: 'recorded', summary: 'x' }] });
    expect(stale.code).toBe(1);
    expect(stale.err.error.code).toBe('stale');
    expect(selectPending(state()).map(e => e.id)).toContain(late.entryId);

    // 6. Run freeze, results with a null metric, observations materialized by the manager.
    await apply([
      { type: 'run.freeze', betId: 'B-W1', expectedPlanVersion: 2, mode: 'external', participant: 'P-01', context: 'peer session; assisted once' },
      { type: 'ack', reportId: late.entryId, disposition: 'applied', summary: 'run frozen' },
    ]);
    const runId = state().entries.find(e => e.data.kind === 'run')!.id;
    const results = await submit('rv', { kind: 'results', runId, rawNotes: 'Peer finished; said the questions were sharp; no timer.', observations: [
      { value: { kind: 'outcome', text: 'peer completed the draft', taskSuccess: true }, provenance: 'observed', sourceExcerpt: 'Peer finished', refs: [] },
      { value: { kind: 'metric', metricId: 'M1', value: null, baselineValue: null, note: 'not timed' }, provenance: 'unknown', sourceExcerpt: 'no timer', refs: [] },
      { value: { kind: 'question', questionId: 'Q1', answer: 'the questions were sharp' }, provenance: 'participant_said', sourceExcerpt: 'said the questions were sharp', refs: [] },
    ] });
    const resultsPayload = (state().entries.find(e => e.id === results.entryId)!.data as { payload: Extract<Report, { kind: 'results' }> }).payload;
    await apply([
      ...resultsPayload.observations.map(o => ({ type: 'entry.add', scope: { betId: 'B-W1' }, data: { kind: 'observation', runId, ...o } })),
      { type: 'ack', reportId: results.entryId, disposition: 'applied', summary: '3 observations' },
    ]);
    const obsIds = state().entries.filter(e => e.data.kind === 'observation').map(e => e.id);
    expect(obsIds).toHaveLength(3);

    // 7. Review → manager checks evidence ids, stores the review, closes only this bet, advances one node narrowly.
    const nextBetContext = 'Root R / target P1. Previous bet B-W1, run ' + runId + '. One peer completed; time unmeasured. Next: time a comparable task.';
    const review = await submit('rv', { kind: 'review', recommendation: { verdict: 'inconclusive', summary: 'one peer completed; effort unmeasured', limitations: 'n=1, assisted, no timer', evidenceIds: obsIds, nextBetContext }, basedOnRunIds: [runId] });
    const bet = state().bets.find(b => b.id === 'B-W1')!;
    const p1n = state().nodes.find(n => n.id === 'P1')!;
    await apply([
      { type: 'bet.put', value: { ...bet, phase: 'closed', review: { verdict: 'inconclusive', summary: 'one peer completed; effort unmeasured', limitations: 'n=1, assisted, no timer', evidenceIds: obsIds, nextBetContext } }, reason: 'review accepted', sourceIds: [review.entryId] },
      { type: 'node.put', value: { ...p1n, stage: 'supported', evidenceIds: [obsIds[0]], verificationScope: 'one assisted peer, fixture pilot' }, reason: 'scope-limited support', sourceIds: [review.entryId] },
      { type: 'ack', reportId: review.entryId, disposition: 'applied', summary: 'B-W1 closed inconclusive' },
    ]);
    expect(state().bets.find(b => b.id === 'B-O1')!.phase).toBe('explore'); // other bet untouched
    expect(state().nodes.find(n => n.id === 'R')!.stage).toBe('framed'); // no premature verified root
    expect(selectPending(state())).toHaveLength(0);

    // 8. Tree diff since the seed, and copy-ready next-bet context.
    const diff = selectDiff(state(), 'R', seedSeq);
    expect(diff.groups.map(g => g.entityId)).toEqual(expect.arrayContaining(['F1', 'P1', 'B-W1']));
    const prompt = renderStartPrompt(state(), { role: 'bet-manager', purpose: 'next-bet', workspacePath: ws, betId: 'B-W1' });
    expect(prompt).toContain(nextBetContext);
    expect(prompt).toContain(ws);
    // Found live: a pasted prompt cannot run /org-attach, so the prompt names it as the user's own step. The next bet
    // is a NEW bet: the fresh session binds a new id, not the closed B-W1 (flow 4, test/review-loop.test.ts).
    expect(prompt).toContain('Attach first: the user types /org-attach bet-manager <new-bet-id> --workspace');
    expect(prompt).not.toMatch(/^First run:/m);

    // 9. Restart restores state, receipts and bindings; the frozen run is unchanged.
    const before = JSON.stringify(state());
    await server.close();
    server = await startServer({ workspace: ws, port: 0 });
    expect(JSON.stringify(state())).toBe(before);
    const replay = await submit('ex', ts, ['--dedupe', key, '--request-id', 'notification-repeat']);
    expect(replay.replayed).toBe(true);
  });
});
