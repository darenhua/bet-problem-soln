// Flow 4 — the review closes the iteration loop, through the real server + CLI (fixture IDs only; nothing here is a
// real result and nothing touches Linear): bet with exploring one-liners → deliverables implementing with Linear
// projects/tickets and a results sheet → execute → run frozen → results → review → tree updated, bet closed →
// next-bet handoff on the page → a fresh bet manager proposes a NEW bet with exploring one-liner deliverables.
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, describe, expect, it } from 'vitest';
import { runCli } from '../src/shell/cli';
import { initWorkspace, loadDoc } from '../src/shell/json';
import { startServer, type RunningServer } from '../src/shell/server';
import { reduce } from '../src/core/reduce';
import { renderStartPrompt, selectBetDiff, selectDiff, selectPending, selectReviewContext, type PromptInput } from '../src/core/select';
import { State as StateSchema, type Bet, type Binding, type Deliverable, type ProblemNode, type Report, type Review, type State } from '../src/core/types';
import { ReviewHandoff } from '../src/ui/App';

const SCRATCH = process.env.ORG_TEST_TMP ?? '/tmp/claude-1000/s/604217136707/scratchpad';
fs.mkdirSync(SCRATCH, { recursive: true });
const servers: RunningServer[] = [];
afterAll(async () => { for (const s of servers) await s.close(); });

const SHEET = 'https://claude.ai/artifact/fixture-results-sheet-b1';

/** One temp workspace with its own server on an ephemeral port (never 4317, never the real .organizer/). */
async function harness() {
  const ws = fs.mkdtempSync(path.join(SCRATCH, 'review-loop-'));
  initWorkspace(ws);
  servers.push(await startServer({ workspace: ws, port: 0 }));
  const org = async (argv: string[], stdin?: unknown) => {
    let out = '';
    let err = '';
    const code = await runCli([...argv, '--workspace', ws], {
      cwd: ws, env: {}, readStdin: async () => (stdin === undefined ? '' : JSON.stringify(stdin)),
      out: t => { out += t; }, err: t => { err += t; },
    });
    const parse = (t: string) => { try { return JSON.parse(t); } catch { return t; } };
    return { code, out: parse(out), err: parse(err) };
  };
  const state = (): State => loadDoc(ws).state;
  const ok = async (argv: string[], stdin?: unknown) => {
    const r = await org(argv, stdin);
    if (r.code !== 0) throw new Error(`org ${argv.join(' ')} failed: ${JSON.stringify(r.err)}`);
    return r.out;
  };
  const apply = (commands: unknown[]) => ok(['apply', '-', '--session', 'tm'], { expectedRevision: state().revision, commands });
  const tryApply = (commands: unknown[]) => org(['apply', '-', '--session', 'tm'], { expectedRevision: state().revision, commands });
  const submit = (session: string, report: Report) => ok(['submit', '-', '--session', session], report);
  const trySubmit = (session: string, report: Report) => org(['submit', '-', '--session', session], report);
  const prompt = (input: Omit<PromptInput, 'workspacePath'>) => renderStartPrompt(state(), { ...input, workspacePath: ws });
  const bet = (id: string) => state().bets.find(b => b.id === id)!;
  const nodeOf = (id: string) => state().nodes.find(n => n.id === id)!;
  return { ws, org, ok, state, apply, tryApply, submit, trySubmit, prompt, bet, nodeOf };
}
type H = Awaited<ReturnType<typeof harness>>;

const node = (id: string, parentId: string | null, kind: ProblemNode['kind'], title: string, extra: Partial<ProblemNode> = {}): ProblemNode => ({
  id, parentId, kind, title, problem: `${title}: obstacle`, rationale: 'why it matters', context: 'Fixture tree.', candidateSolution: '',
  dependsOnIds: [], criterion: `${title} criterion`, verificationScope: 'fixture pilot', stage: 'framed', evidenceIds: [], ...extra,
});
const protocol = { task: 'Bring a real idea and get a draft.', baseline: 'usual assistant', successCriterion: 'participant calls the draft theirs', questions: [{ id: 'B1-Q1', text: 'Does the draft sound like you?' }], metrics: [{ id: 'B1-M1', name: 'Task time', unit: 'minutes', method: 'timer', criterion: 'under 15' }] };
const betOf = (id: string, extra: Partial<Bet> = {}): Bet => ({
  id, rootId: 'R', targetNodeId: 'F1', scopeNodeIds: ['P1', 'F1'], title: 'Sharper questions', hypothesis: 'Sharper questions make the draft feel like mine.',
  protocol, dueAt: null, phase: 'explore', planVersion: 1, startSeq: 0, nextAction: 'find a peer', review: null,
  linearInitiative: null, exploreProject: null, exploreTickets: [], resultsSheetUrl: null, kind: 'outcome', outcome: 'A peer calls the draft theirs.', ...extra,
} as Bet);
const oneLiner = (betId: string, id: string, title: string, spec: Deliverable['spec']): Deliverable => ({
  id, betId, title, linearProject: null, spec, acceptance: [], status: 'exploring', tickets: [], selectedArtifactIds: [], readyEvidenceIds: [],
});
const rowsOf = (betId: string, p: string): Deliverable[] => [
  oneLiner(betId, `${p}-P`, 'One peer with a real idea', { kind: 'person', audience: 'peer', candidate: '', outreach: 'ask', sessionTime: null }),
  oneLiner(betId, `${p}-C`, 'Say why the questions matter', { kind: 'communication', understand: '', feel: '', story: '', format: '' }),
  oneLiner(betId, `${p}-F`, 'Rant to questions to draft', { kind: 'flow', steps: [], solutions: [] }),
  oneLiner(betId, `${p}-A`, 'Ask them to use it again', { kind: 'cta', ask: '', behaviorToObserve: '' }),
];

/** Steps shared by the supported and rejected runs, up to persisted results. Returns the ids the review cites. */
async function throughResults(h: H) {
  for (const [role, bet, d, s] of [['tree-manager', '', '', 'tm'], ['bet-manager', 'B-1', '', 'bm'], ['execution', 'B-1', 'B1-F', 'ex'], ['reviewer', 'B-1', '', 'rv']])
    await h.ok(['attach', role, ...(bet ? [bet] : []), ...(d ? [d] : []), '--session', s]);

  // Seed: R → P1 → F1, R → P2 → F2.
  await h.apply([
    { type: 'node.put', value: node('R', null, 'goal', 'Turn rants into writing'), reason: 'seed', sourceIds: [] },
    { type: 'node.put', value: node('P1', 'R', 'subproblem', 'Clarify intent'), reason: 'seed', sourceIds: [] },
    { type: 'node.put', value: node('F1', 'P1', 'flow', 'Rant to intent questions'), reason: 'seed', sourceIds: [] },
    { type: 'node.put', value: node('P2', 'R', 'subproblem', 'Reuse criteria'), reason: 'seed', sourceIds: [] },
    { type: 'node.put', value: node('F2', 'P2', 'flow', 'Carry criteria into the next draft', { stage: 'open' }), reason: 'seed', sourceIds: [] },
  ]);

  // Flow 2: the bet manager's vague one-liner bet with four exploring one-liner rows; the tree manager commits it.
  const proposal = await h.submit('bm', { kind: 'bet_proposal', bet: betOf('B-1'), deliverables: rowsOf('B-1', 'B1'), reason: 'first bet' });
  await h.apply([
    { type: 'bet.put', value: betOf('B-1'), reason: 'accepted proposal', sourceIds: [proposal.entryId] },
    ...rowsOf('B-1', 'B1').map(d => ({ type: 'deliverable.put', value: d, reason: 'one-liner row', sourceIds: [proposal.entryId] })),
    { type: 'ack', reportId: proposal.entryId, disposition: 'applied', summary: 'B-1 committed' },
  ]);
  expect(h.state().deliverables.filter(d => d.betId === 'B-1').map(d => d.status)).toEqual(['exploring', 'exploring', 'exploring', 'exploring']);

  // Flow 3: the flow row becomes a Linear project with a ticket; the bet gets its initiative and results sheet; execute.
  const linked = await h.submit('bm', { kind: 'context', text: 'Linear project and ticket FIX-1 made for B1-F; results sheet published.', refs: [{ label: 'FIX-1', uri: 'https://linear.example/FIX-1' }, { label: 'results sheet', uri: SHEET }] });
  const flow = h.state().deliverables.find(d => d.id === 'B1-F')!;
  await h.apply([
    { type: 'deliverable.put', value: { ...flow, status: 'implementing', linearProject: { id: 'FIX-P1', url: 'https://linear.example/project/fix-p1', name: 'Rant to draft' }, tickets: [{ id: 'FIX-1', url: 'https://linear.example/FIX-1', title: 'Question step prototype', nodeIds: ['F1'] }] }, reason: 'project + ticket made', sourceIds: [linked.entryId] },
    { type: 'bet.put', value: { ...h.bet('B-1'), phase: 'execute', resultsSheetUrl: SHEET, linearInitiative: { id: 'FIX-I1', url: 'https://linear.example/initiative/fix-i1', name: 'Sharper questions' } }, reason: 'results sheet ready', sourceIds: [linked.entryId] },
    { type: 'ack', reportId: linked.entryId, disposition: 'applied', summary: 'linked' },
  ]);

  // Execution: the ticket goes Done and the session reports what it built.
  const ts = await h.submit('ex', { kind: 'ticket_state', before: { id: 'FIX-1', stateId: 's-started', name: 'In Progress', type: 'started', updatedAt: '2026-12-06T10:00:00Z' }, after: { id: 'FIX-1', stateId: 's-done', name: 'Done', type: 'completed', updatedAt: '2026-12-06T11:00:00Z' } });
  const work = await h.submit('ex', { kind: 'work', ticketIds: ['FIX-1'], accomplished: 'Question step asks three consequential questions before drafting', artifacts: [{ label: 'branch', uri: 'fixtures/question-step' }], checks: ['2 fixture rants'], discoveries: [], blockers: [], suggestedNext: 'peer run' });
  // The tree manager may not cite execution progress as stage evidence (SPEC 6.3)...
  const f1 = h.nodeOf('F1');
  const refused = await h.tryApply([{ type: 'node.put', value: { ...f1, stage: 'prototyped', evidenceIds: [work.entryId] }, reason: 'work report', sourceIds: [work.entryId] }]);
  expect(refused.code).toBe(1);
  expect(JSON.stringify(refused.err)).toMatch(/progress, not evidence/);
  // ...but records what was implemented as context, with the reports as sources.
  await h.apply([
    { type: 'node.put', value: { ...f1, candidateSolution: 'Three consequential questions before the draft (built, FIX-1).' }, reason: 'implemented per work report', sourceIds: [work.entryId, ts.entryId] },
    { type: 'ack', reportId: ts.entryId, disposition: 'recorded', summary: 'FIX-1 done (progress only)' },
    { type: 'ack', reportId: work.entryId, disposition: 'applied', summary: 'F1 candidate solution: built' },
  ]);
  expect(h.nodeOf('F1').stage).toBe('framed');

  // The reviewer's start prompt (pane 4) carries the results sheet and the execution context, labelled as progress.
  const before = h.prompt({ role: 'reviewer', purpose: 'review', betId: 'B-1' });
  expect(before).toContain('/org-attach reviewer B-1');
  expect(before).toContain(`Results sheet: ${SHEET}`);
  expect(before).toContain('Hypothesis: Sharper questions make the draft feel like mine.');
  expect(before).toMatch(/never evidence/i);
  expect(before).toContain('B1-F "Rant to questions to draft" (flow, implementing');
  expect(before).toContain('Linear project Rant to draft');
  expect(before).toContain('FIX-1 Done (completed)');
  expect(before).toContain(`work reports ${work.entryId}`);
  expect(before).toContain('B1-P "One peer with a real idea" (person, exploring');
  expect(before).toMatch(/No frozen run yet: submit a run_request \(expectedPlanVersion 1\)/);
  expect(selectReviewContext(h.state(), 'B-1')!.deliverables.find(d => d.id === 'B1-F')!.workReportIds).toEqual([work.entryId]);

  // The test with a real person happens off screen; the reviewer asks for the freeze, the tree manager freezes.
  const rr = await h.submit('rv', { kind: 'run_request', mode: 'external', participant: 'P-01', context: 'peer session, unassisted', expectedPlanVersion: h.bet('B-1').planVersion });
  await h.apply([
    { type: 'run.freeze', betId: 'B-1', expectedPlanVersion: h.bet('B-1').planVersion, mode: 'external', participant: 'P-01', context: 'peer session, unassisted' },
    { type: 'ack', reportId: rr.entryId, disposition: 'applied', summary: 'run frozen' },
  ]);
  const runId = h.state().entries.find(e => e.data.kind === 'run')!.id;
  expect(h.prompt({ role: 'reviewer', purpose: 'review', betId: 'B-1' })).toContain(`Frozen runs: ${runId}`);
  return { runId, workId: work.entryId };
}

async function results(h: H, runId: string, success: boolean) {
  const r = await h.submit('rv', { kind: 'results', runId, rawNotes: success ? 'Fixture: P-01 finished and said "that is what I meant". No timer.' : 'Fixture: P-01 gave up at the questions; said they were beside the point. No timer.', observations: [
    { value: { kind: 'outcome', text: success ? 'P-01 finished the draft unassisted' : 'P-01 stopped at the questions', taskSuccess: success }, provenance: 'observed', sourceExcerpt: success ? 'P-01 finished' : 'P-01 gave up', refs: [] },
    { value: { kind: 'question', questionId: 'B1-Q1', answer: success ? 'that is what I meant' : 'beside the point' }, provenance: 'participant_said', sourceExcerpt: 'said', refs: [] },
    { value: { kind: 'metric', metricId: 'B1-M1', value: null, baselineValue: null, note: 'not timed' }, provenance: 'unknown', sourceExcerpt: 'No timer', refs: [] },
  ] });
  return r.entryId as string;
}

/** The tree manager's review batch: materialize observations, apply stage changes, store the review verbatim, close only this bet. */
async function reconcileReview(h: H, runId: string, resultsId: string, reviewId: string, rec: Review, nodes: (obs: string[]) => unknown[]) {
  const payload = (h.state().entries.find(e => e.id === resultsId)!.data as { payload: Extract<Report, { kind: 'results' }> }).payload;
  const labels = payload.observations.map((_, i) => `$o${i}`);
  await h.apply([
    ...payload.observations.map((o, i) => ({ type: 'entry.add', as: labels[i], scope: { betId: 'B-1' }, data: { kind: 'observation', runId, ...o } })),
    ...nodes(labels),
    { type: 'bet.put', value: { ...h.bet('B-1'), phase: 'closed', review: { ...rec, evidenceIds: [...rec.evidenceIds, ...labels] } }, reason: `review ${reviewId} stored verbatim; added observations materialized from ${resultsId} in this batch`, sourceIds: [reviewId, resultsId] },
    { type: 'ack', reportId: resultsId, disposition: 'applied', summary: '3 observations' },
    { type: 'ack', reportId: reviewId, disposition: 'applied', summary: `B-1 closed ${rec.verdict}` },
  ]);
}

const page = (h: H) => {
  const prompt = (input: Omit<PromptInput, 'workspacePath' | 'orgBin'>) => renderStartPrompt(h.state(), { ...input, workspacePath: h.ws });
  return renderToStaticMarkup(createElement(ReviewHandoff, { state: h.state(), betId: 'B-1', prompt }));
};

describe('flow 4: review completes the iteration loop', () => {
  it('supported: evidence moves the narrow node, the bet closes, the handoff leads to a new one-liner bet', async () => {
    const h = await harness();
    const { runId, workId } = await throughResults(h);
    const resultsId = await results(h, runId, true);

    // A supported verdict that cites only execution progress, or nothing, is refused at the reviewer's submit,
    // not later at the tree manager's bet.put.
    const weak: Review = { verdict: 'supported', summary: 'built and done', limitations: 'n=1', evidenceIds: [workId], nextBetContext: 'x' };
    const r1 = await h.trySubmit('rv', { kind: 'review', recommendation: weak, basedOnRunIds: [runId] });
    expect(r1.code).toBe(1);
    expect(r1.err.error.code).toBe('invalid');
    expect(r1.err.error.message).toMatch(/must cite evidence from bet B-1/);
    expect((await h.trySubmit('rv', { kind: 'review', recommendation: { ...weak, evidenceIds: [] }, basedOnRunIds: [runId] })).code).toBe(1);

    const nextBetContext = `Root R, previous bet B-1 (run ${runId}). One unassisted peer called the draft theirs; time unmeasured. Climb to P1: do sharper questions hold for a second person and a timed task?`;
    const rec: Review = { verdict: 'supported', summary: 'P-01 finished unassisted and called the draft theirs.', limitations: 'One participant, untimed. Recommended tree changes: F1 supported, scope narrowed to P-01 and this task; P1 context only; R unchanged.', evidenceIds: [resultsId, runId], nextBetContext };
    const review = await h.submit('rv', { kind: 'review', recommendation: rec, basedOnRunIds: [runId] });

    // Before the tree manager reconciles, the page shows the proposal in full but offers no next-bet prompt yet.
    let html = page(h);
    expect(html).toContain('Proposed by the reviewer, not yet reconciled');
    expect(html).toContain('Recommended tree changes: F1 supported');
    expect(html).toContain(SHEET);
    expect(html).not.toContain('Copy next-bet prompt');

    const f1 = h.nodeOf('F1');
    const p1 = h.nodeOf('P1');
    await reconcileReview(h, runId, resultsId, review.entryId, rec, labels => [
      { type: 'node.put', value: { ...f1, stage: 'supported', evidenceIds: [labels[0], labels[1]], verificationScope: 'P-01, one unassisted task' }, reason: 'supported by B-1 run', sourceIds: [review.entryId] },
      { type: 'node.put', value: { ...p1, context: `${p1.context} B-1: one peer called a sharper-questions draft theirs.` }, reason: 'context only', sourceIds: [review.entryId] },
    ]);

    // Tree updated, only this bet closed, no parent promoted.
    expect(h.bet('B-1').phase).toBe('closed');
    expect(h.bet('B-1').review!.verdict).toBe('supported');
    expect(h.bet('B-1').review!.nextBetContext).toBe(nextBetContext);
    expect(h.nodeOf('F1').stage).toBe('supported');
    expect(h.nodeOf('P1').stage).toBe('framed');
    expect(h.nodeOf('R').stage).toBe('framed');
    expect(selectPending(h.state())).toHaveLength(0);

    // The tree diff beside the closed bet shows the stage, the evidence and the narrowed scope.
    const diff = selectBetDiff(h.state(), 'B-1')!;
    expect(diff.closed).toBe(true);
    const f1Change = diff.groups.find(g => g.entityId === 'F1')!.changes.at(-1)!;
    expect(f1Change.fields.map(f => f.field)).toEqual(expect.arrayContaining(['stage', 'evidenceIds', 'verificationScope']));
    expect(diff.fromThisBet).toContain(f1Change.entryId);
    expect(diff.groups.find(g => g.entityId === 'B1-F')!.title).toBe('Rant to questions to draft');

    // The page now shows the stored review with a copy-ready next-bet prompt.
    html = page(h);
    expect(html).toContain('Copy next-bet prompt');
    expect(html).not.toContain('not yet reconciled');

    // The next-bet prompt binds a fresh session to a NEW bet id and asks for one-liners derived from the tree.
    const next = h.prompt({ role: 'bet-manager', purpose: 'next-bet', betId: 'B-1' });
    expect(next).toContain(nextBetContext);
    expect(next).toContain('/org-attach bet-manager <new-bet-id>');
    expect(next).not.toContain('/org-attach bet-manager B-1');
    expect(next).toContain('First agree a new stable bet ID');
    expect(next).toMatch(/previous bet B-1 "Sharper questions" \(supported\)/i);
    expect(next).toContain('F1 supported');
    expect(next).toMatch(/one-liner hypothesis/);
    expect(next).toMatch(/one-liner deliverables/);
    expect(h.prompt({ role: 'bet-manager', purpose: 'next-bet' })).toContain(nextBetContext);

    // Flow 2 again: a fresh bet-manager session bound to B-2 proposes the next bet; the tree manager commits it.
    await h.ok(['attach', 'bet-manager', 'B-2', '--session', 'bm2']);
    const b2 = betOf('B-2', { targetNodeId: 'P1', scopeNodeIds: ['P1', 'F1'], title: 'Second person, timed', hypothesis: 'Sharper questions hold for a second person.', outcome: 'A second peer calls the draft theirs in under 15 minutes.' } as Partial<Bet>);
    const p2 = await h.submit('bm2', { kind: 'bet_proposal', bet: b2, deliverables: rowsOf('B-2', 'B2'), reason: `next bet from B-1's review (${review.entryId})` });
    await h.apply([
      { type: 'bet.put', value: b2, reason: 'next bet from B-1 handoff', sourceIds: [p2.entryId, review.entryId] },
      ...rowsOf('B-2', 'B2').map(d => ({ type: 'deliverable.put', value: d, reason: 'one-liner row', sourceIds: [p2.entryId] })),
      { type: 'ack', reportId: p2.entryId, disposition: 'applied', summary: 'B-2 committed' },
    ]);
    expect(h.bet('B-2').phase).toBe('explore');
    expect(h.bet('B-2').planVersion).toBe(1);
    const b2rows = h.state().deliverables.filter(d => d.betId === 'B-2');
    expect(b2rows.map(d => [d.status, d.linearProject, d.tickets.length])).toEqual(Array(4).fill(['exploring', null, 0]));
    expect(b2rows.every(d => d.title.length > 0)).toBe(true);
    expect(h.bet('B-1').review).toEqual(expect.objectContaining({ verdict: 'supported', nextBetContext }));
    expect(h.bet('B-1').phase).toBe('closed');
  });

  it('rejected: the problem stays open with the failed solution recorded; the bet closes with a handoff', async () => {
    const h = await harness();
    const { runId } = await throughResults(h);
    const resultsId = await results(h, runId, false);
    const nextBetContext = `Root R, previous bet B-1 (run ${runId}). P-01 found the questions beside the point. Refine: ask about the reader instead of the writer, keep F1 open.`;
    const rec: Review = { verdict: 'rejected', summary: 'P-01 stopped at the questions.', limitations: 'One participant. Recommended tree changes: F1 stays framed; record the failed question set as a candidate that did not work.', evidenceIds: [resultsId, runId], nextBetContext };
    const review = await h.submit('rv', { kind: 'review', recommendation: rec, basedOnRunIds: [runId] });
    const f1 = h.nodeOf('F1');
    await reconcileReview(h, runId, resultsId, review.entryId, rec, () => [
      { type: 'node.put', value: { ...f1, context: `${f1.context} B-1 rejected: three writer-focused questions felt beside the point to P-01.`, candidateSolution: 'Open: questions about the reader (writer-focused set failed in B-1).' }, reason: 'failed solution, problem stays open', sourceIds: [review.entryId] },
    ]);
    expect(h.bet('B-1').phase).toBe('closed');
    expect(h.nodeOf('F1').stage).toBe('framed');
    expect(h.state().nodes.some(n => n.stage === 'invalidated')).toBe(false);
    const next = h.prompt({ role: 'bet-manager', purpose: 'next-bet', betId: 'B-1' });
    expect(next).toContain(nextBetContext);
    expect(next).toMatch(/previous bet B-1 "Sharper questions" \(rejected\)/i);
    expect(next).toContain('F1 framed');
    expect(page(h)).toContain('Copy next-bet prompt');
  });
});

describe('flow 4 skills teach the review boundary', () => {
  const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  it('review-bet reads the results sheet, treats execution as context, and hands off a refined or climbing hypothesis', () => {
    const t = read('.claude/skills/review-bet/SKILL.md');
    expect(t).toContain('resultsSheetUrl');
    expect(t).toMatch(/work reports, ticket states/i);
    expect(t).toMatch(/refined hypothesis/);
  });
  it('verify-node records implementation as sources, keeps a rejected problem open, closes only the reviewed bet', () => {
    const t = read('.claude/skills/verify-node/SKILL.md');
    expect(t).toMatch(/`sourceIds`, never as `evidenceIds`/);
    expect(t).toMatch(/rejected verdict keeps the problem/);
    expect(t).toMatch(/closing only that bet/);
  });
  it('the reviewer role names the results sheet and the execution context', () => {
    const t = read('.claude/agents/reviewer.md');
    expect(t).toMatch(/results sheet/i);
    expect(t).toMatch(/never as evidence/i);
  });
});

// ---------------------------------------------------------------- one test per gap, on the shipped seed (no server)

describe('flow 4 gaps, one by one', () => {
  const SEED: State = StateSchema.parse(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'examples', 'seed-state.json'), 'utf8')));
  const TM: Binding = { sessionId: 'tm', role: 'tree-manager' };
  const REV: Binding = { sessionId: 'rv', role: 'reviewer', betId: 'B-SAT' };
  let n = 0;
  const meta = () => ({ at: '2026-12-06T10:00:00.000Z', newId: (p: string) => `${p}-${++n}` });
  const step = (s: State, actor: Binding, commands: unknown[]) =>
    reduce(s, { actor, requestId: `q-${++n}`, commands: commands as never, ...(actor.role === 'tree-manager' ? { expectedRevision: s.revision } : {}) }, meta()).state;
  const last = (s: State) => s.entries.at(-1)!.id;
  const WS = '/abs/ws';

  /** Seed → B-SAT closed with a stored review whose handoff names root and run; F1 narrowed with evidence. */
  function reviewed() {
    let s = step(SEED, TM, [{ type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'external', participant: 'P-01', context: 'fixture' }]);
    const runId = last(s);
    s = step(s, TM, [{ type: 'entry.add', scope: { betId: 'B-SAT' }, data: { kind: 'observation', runId, value: { kind: 'other', text: 'fixture' }, provenance: 'observed', sourceExcerpt: 'x', refs: [] } }]);
    const obsId = last(s);
    const f1 = s.nodes.find(x => x.id === 'F1')!;
    const sat = s.bets.find(b => b.id === 'B-SAT')!;
    s = step(s, TM, [
      { type: 'node.put', value: { ...f1, stage: 'supported', evidenceIds: [obsId], verificationScope: 'P-01 only' }, reason: 'review', sourceIds: [obsId] },
      { type: 'bet.put', value: { ...sat, phase: 'closed', review: { verdict: 'supported', summary: 's', limitations: 'l', evidenceIds: [obsId], nextBetContext: 'HANDOFF-SAT' } }, reason: 'review', sourceIds: [obsId] },
    ]);
    return { s, runId, obsId };
  }

  it('a supported or rejected review report citing only execution progress is refused at submit', () => {
    let s = step(SEED, TM, [{ type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'external', participant: 'P-01', context: 'fixture' }]);
    const runId = last(s);
    s = step(s, { sessionId: 'ex', role: 'execution', betId: 'B-SAT', deliverableId: 'D-FLOW' }, [{ type: 'submit', scope: { betId: 'B-SAT', deliverableId: 'D-FLOW' }, payload: { kind: 'work', ticketIds: [], accomplished: 'built', artifacts: [], checks: [], discoveries: [], blockers: [], suggestedNext: '' } }]);
    const workId = last(s);
    const review = (verdict: Review['verdict'], evidenceIds: string[]) => ({ type: 'submit', scope: { betId: 'B-SAT' }, payload: { kind: 'review', basedOnRunIds: [runId], recommendation: { verdict, summary: 's', limitations: 'l', evidenceIds, nextBetContext: 'n' } } });
    expect(() => step(s, REV, [review('supported', [workId])])).toThrow(/must cite evidence from bet B-SAT/);
    expect(() => step(s, REV, [review('rejected', [])])).toThrow(/must cite evidence from bet B-SAT/);
    expect(() => step(s, REV, [review('inconclusive', [workId])])).not.toThrow();
    expect(() => step(s, REV, [review('supported', [runId])])).not.toThrow();
  });

  it('the reviewer prompt carries the results sheet, the hypothesis and the execution context, and asks for a freeze first', () => {
    const s = structuredClone(SEED);
    s.bets = s.bets.map(b => (b.id === 'B-SAT' ? { ...b, resultsSheetUrl: SHEET } : b));
    const p = renderStartPrompt(s, { role: 'reviewer', workspacePath: WS, betId: 'B-SAT' });
    expect(p).toContain(`Results sheet: ${SHEET}`);
    expect(p).toContain(`Hypothesis: ${s.bets[0].hypothesis}`);
    expect(p).toMatch(/Execution context \(what was built: progress, never evidence\)/);
    expect(p).toContain('D-FLOW');
    expect(p).toContain('No frozen run yet: submit a run_request (expectedPlanVersion 1)');
    const none = renderStartPrompt(SEED, { role: 'reviewer', workspacePath: WS, betId: 'B-SAT' });
    expect(none).toContain('Results sheet: none linked yet');
  });

  it('the next-bet prompt binds a new bet id, names the previous bet, its verdict and the tree as it now stands', () => {
    const { s } = reviewed();
    const p = renderStartPrompt(s, { role: 'bet-manager', purpose: 'next-bet', workspacePath: WS, betId: 'B-SAT' });
    expect(p).toContain('/org-attach bet-manager <new-bet-id>');
    expect(p).not.toContain('/org-attach bet-manager B-SAT');
    expect(p).toContain('First agree a new stable bet ID');
    expect(p).toMatch(/previous bet B-SAT "[^"]+" \(supported\)/i);
    expect(p).toContain('F1 supported');
    expect(p).toContain('HANDOFF-SAT');
    expect(p).toMatch(/one-liner hypothesis/);
    expect(p).toMatch(/one-liner deliverables .*exploring/);
  });

  it('the tree diff shows evidence and narrowed scope on a node, and titles a deliverable by its one-liner', () => {
    const { s, obsId } = reviewed();
    const d = s.deliverables.find(x => x.id === 'D-FLOW')!;
    const s2 = step(s, TM, [{ type: 'deliverable.put', value: { ...d, title: 'Rant to draft' }, reason: 'one-liner', sourceIds: [] }]);
    const diff = selectDiff(s2, 'G1', 0);
    const f1 = diff.groups.find(g => g.entityId === 'F1')!.changes.at(-1)!;
    expect(f1.fields).toEqual(expect.arrayContaining([
      { field: 'evidenceIds', before: [], after: [obsId] },
      { field: 'verificationScope', before: expect.any(String), after: 'P-01 only' },
    ]));
    const dg = diff.groups.find(g => g.entityId === 'D-FLOW')!;
    expect(dg.title).toBe('Rant to draft');
    expect(dg.changes.at(-1)!.fields.map(f => f.field)).toContain('title');
  });

  it('the page shows a pending review in full without a copy button, and the results sheet link', () => {
    let s = structuredClone(SEED);
    s.bets = s.bets.map(b => (b.id === 'B-SAT' ? { ...b, resultsSheetUrl: SHEET } : b));
    s = step(s, TM, [{ type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'external', participant: 'P-01', context: 'fixture' }]);
    const runId = last(s);
    s = step(s, REV, [{ type: 'submit', scope: { betId: 'B-SAT' }, payload: { kind: 'review', basedOnRunIds: [runId], recommendation: { verdict: 'supported', summary: 'SUMMARY-X', limitations: 'Recommended tree changes: F1 supported', evidenceIds: [runId], nextBetContext: 'HANDOFF-PENDING' } } }]);
    const prompt = (input: Omit<PromptInput, 'workspacePath' | 'orgBin'>) => renderStartPrompt(s, { ...input, workspacePath: WS });
    const html = renderToStaticMarkup(createElement(ReviewHandoff, { state: s, betId: 'B-SAT', prompt }));
    expect(html).toContain('Proposed by the reviewer, not yet reconciled');
    expect(html).toContain('Recommended tree changes: F1 supported');
    expect(html).toContain('HANDOFF-PENDING');
    expect(html).toContain(`href="${SHEET}"`);
    expect(html).not.toContain('Copy next-bet prompt');
    expect(html).toContain('Copy manager reconcile prompt'); // the pending review needs the tree manager, at any phase
  });
});

describe('flow 4: results and reviews belong to a bet', () => {
  it('a reviewer attached without a bet id cannot submit results or a review that belongs to no bet', () => {
    const SEED: State = StateSchema.parse(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'examples', 'seed-state.json'), 'utf8')));
    const TM: Binding = { sessionId: 'tm', role: 'tree-manager' };
    const LOOSE: Binding = { sessionId: 'rv-loose', role: 'reviewer' };
    let n = 100;
    const meta = () => ({ at: '2026-12-06T10:00:00.000Z', newId: (p: string) => `${p}-${++n}` });
    const step = (s: State, actor: Binding, commands: unknown[]) =>
      reduce(s, { actor, requestId: `l-${++n}`, commands: commands as never, ...(actor.role === 'tree-manager' ? { expectedRevision: s.revision } : {}) }, meta()).state;
    const s = step(SEED, TM, [{ type: 'run.freeze', betId: 'B-SAT', expectedPlanVersion: 1, mode: 'external', participant: 'P-01', context: 'fixture' }]);
    const runId = s.entries.at(-1)!.id;
    const results = { kind: 'results', runId, rawNotes: 'fixture', observations: [] };
    const review = { kind: 'review', basedOnRunIds: [runId], recommendation: { verdict: 'supported', summary: 's', limitations: 'l', evidenceIds: [runId], nextBetContext: 'n' } };
    expect(() => step(s, LOOSE, [{ type: 'submit', scope: {}, payload: results }])).toThrow(/must be scoped to an existing bet/);
    expect(() => step(s, LOOSE, [{ type: 'submit', scope: {}, payload: review }])).toThrow(/must be scoped to an existing bet/);
    expect(() => step(s, LOOSE, [{ type: 'submit', scope: { betId: 'B-SAT' }, payload: review }])).not.toThrow();
  });
});
