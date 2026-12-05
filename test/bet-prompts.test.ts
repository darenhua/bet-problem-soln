// Flow 2: what the bet manager is told (new-bet / explore start prompts) and what a just-proposed bet looks like
// to the selectors the page uses.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderStartPrompt, selectProposedBets } from '../src/core/select';
import { State, type Bet, type Binding, type Deliverable, type Entry, type Report } from '../src/core/types';

const SEED: State = State.parse(JSON.parse(readFileSync(new URL('../examples/seed-state.json', import.meta.url), 'utf8')));
const WS = '/abs/ws';
const orgBin = '/abs/organizer/bin/org';

const bet: Bet = {
  id: 'B-NEW', kind: 'outcome', rootId: 'G1', targetNodeId: 'P1', scopeNodeIds: ['P1'],
  title: 'Peers get their idea out', hypothesis: 'A rant-first flow helps a peer say what they mean.', outcome: 'A peer ships writing they recognise.',
  protocol: { task: '', baseline: '', successCriterion: '', questions: [], metrics: [] },
  dueAt: null, phase: 'explore', planVersion: 1, startSeq: 0, nextAction: '', review: null,
  linearInitiative: null, exploreProject: null, exploreTickets: [], resultsSheetUrl: null,
};
const row = (id: string, title: string, spec: Deliverable['spec']): Deliverable => ({
  id, betId: 'B-NEW', title, linearProject: null, spec, acceptance: [], status: 'exploring', tickets: [], selectedArtifactIds: [], readyEvidenceIds: [],
});
const rows = [
  row('D-NEW-P', 'Two peers with a real writing task', { kind: 'person', audience: '', candidate: '', outreach: '', sessionTime: null }),
  row('D-NEW-C', 'A way to show what changes', { kind: 'communication', understand: '', feel: '', story: '', format: '' }),
  row('D-NEW-F', 'A rant-to-draft flow', { kind: 'flow', steps: [], solutions: [] }),
  row('D-NEW-A', 'An ask that shows whether they come back', { kind: 'cta', ask: '', behaviorToObserve: '' }),
];
const BM: Binding = { sessionId: 'bm-new', role: 'bet-manager', betId: 'B-NEW' };
let seq = 0;
const report = (id: string, payload: Report, from: Binding = BM): Entry => ({ id, seq: ++seq, at: '2026-12-06T10:00:00Z', scope: { betId: from.betId }, actor: from.sessionId, data: { kind: 'report', from, payload } });
const ack = (id: string, reportId: string): Entry => ({ id, seq: ++seq, at: '2026-12-06T10:00:00Z', scope: {}, actor: 'tm', data: { kind: 'ack', reportId, disposition: 'applied', summary: 'ok' } });
const withEntries = (...entries: Entry[]): State => ({ ...structuredClone(SEED), entries });

describe('selectProposedBets: a just-proposed bet is visible before the tree manager commits it', () => {
  it('lists the latest pending proposal per uncommitted bet id, with its one-liners', () => {
    const first = report('E1', { kind: 'bet_proposal', bet: { ...bet, hypothesis: 'older' }, deliverables: rows, reason: 'r1' });
    const second = report('E2', { kind: 'bet_proposal', bet, deliverables: rows, reason: 'r2' });
    const p = selectProposedBets(withEntries(first, second));
    expect(p.map((x) => [x.reportId, x.bet.id, x.bet.hypothesis])).toEqual([['E2', 'B-NEW', bet.hypothesis]]);
    expect(p[0].supersedes).toEqual(['E1']);
    expect(p[0].deliverables.map((d) => d.title)).toEqual(rows.map((d) => d.title));
    expect(p[0].targetTitle).toBe('Clarify intent with low effort');
  });

  it('keeps a proposal the tree manager acked needs_followup, with its summary, so the bet does not vanish', () => {
    const e = report('E1', { kind: 'bet_proposal', bet, deliverables: rows, reason: 'r' });
    const f: Entry = { ...ack('E2', 'E1'), data: { kind: 'ack', reportId: 'E1', disposition: 'needs_followup', summary: 'target node unclear' } };
    const p = selectProposedBets(withEntries(e, f));
    expect(p.map((x) => [x.reportId, x.followup])).toEqual([['E1', 'target node unclear']]);
  });

  it('drops a proposal once acked or once its bet is committed', () => {
    const e = report('E1', { kind: 'bet_proposal', bet, deliverables: rows, reason: 'r' });
    expect(selectProposedBets(withEntries(e, ack('E2', 'E1')))).toEqual([]);
    const committed = { ...withEntries(e), bets: [...SEED.bets, bet], deliverables: [...SEED.deliverables, ...rows] };
    expect(selectProposedBets(committed)).toEqual([]);
  });
});

describe('new-bet prompt', () => {
  const p = renderStartPrompt(SEED, { role: 'bet-manager', purpose: 'new-bet', workspacePath: WS, orgBin, nodeId: 'P1' });
  it('asks for a vague one-liner bet: a one-line hypothesis, one-liner row titles, all exploring', () => {
    expect(p).toMatch(/one-line hypothesis/);
    expect(p).toMatch(/one-liner `title`/);
    expect(p).toMatch(/exploring/);
    expect(p).toContain('person, communication, flow and cta');
  });
  it('names the node root and the ids already taken, including pending proposals', () => {
    const s = withEntries(report('E1', { kind: 'bet_proposal', bet, deliverables: rows, reason: 'r' }));
    const q = renderStartPrompt(s, { role: 'bet-manager', purpose: 'new-bet', workspacePath: WS, orgBin, nodeId: 'P1' });
    expect(q).toContain('root G1');
    expect(q).toMatch(/Bet ids already taken.*B-SAT.*B-QUEST.*B-STORY.*B-NEW \(proposed\)/);
  });
  it('tells the session to print the exact attach line for the agreed id', () => {
    expect(p).toMatch(/print the exact line \/org-attach bet-manager <id> --workspace \/abs\/ws/);
  });
});

describe('explore prompt', () => {
  it('reads prototypes as code (what exists) and the user turns of their transcripts (intent), quoted with their source', () => {
    const p = renderStartPrompt(SEED, { role: 'bet-manager', purpose: 'explore', workspacePath: WS, orgBin, betId: 'B-SAT' });
    // One transcript reader for both managers: scripts/user-turns.mjs beside bin/org (it drops compaction summaries, plugin wakes, tool results).
    expect(p).toContain('node /abs/organizer/scripts/user-turns.mjs <path>');
    expect(p).toMatch(/tool results/);
    expect(p).toMatch(/compaction summaries/);
    expect(p).toMatch(/context report/);
    expect(p).toMatch(/plan_patch/);
  });
  it('shows the current one-liners of a committed bet', () => {
    const s = structuredClone(SEED);
    s.deliverables = s.deliverables.map((d) => (d.id === 'D-PERSON' ? { ...d, title: 'One peer with a real writing task' } : d));
    const p = renderStartPrompt(s, { role: 'bet-manager', purpose: 'explore', workspacePath: WS, orgBin, betId: 'B-SAT' });
    expect(p).toContain(`Hypothesis: ${SEED.bets[0].hypothesis}`);
    expect(p).toContain('D-PERSON (person, exploring): One peer with a real writing task');
    expect(p).toMatch(/D-COMM \(communication, exploring\): \(no one-liner yet\)/);
  });
  it('for a bet that is still a pending proposal: revise with a bet_proposal of the same id, not a plan_patch', () => {
    const s = withEntries(report('E1', { kind: 'bet_proposal', bet, deliverables: rows, reason: 'r' }));
    const p = renderStartPrompt(s, { role: 'bet-manager', purpose: 'explore', workspacePath: WS, orgBin, betId: 'B-NEW' });
    expect(p).toMatch(/B-NEW is still a pending proposal \(E1\)/);
    expect(p).toContain('D-NEW-P (person, exploring): Two peers with a real writing task');
    expect(p).not.toMatch(/turn them into a plan_patch/);
    expect(p).toMatch(/a revised bet_proposal while the bet is still pending/);
  });
});
