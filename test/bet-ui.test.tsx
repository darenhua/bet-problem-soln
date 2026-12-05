// Flow 2 on the page: a just-proposed bet is listed and selectable, and the bet header shows the one-liner
// hypothesis and one-liner deliverables (title, else the row's kind).
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BetHeaderRows, BetList, BetView, ProposedBetView } from '../src/ui/App';
import { selectProposedBets } from '../src/core/select';
import { State, type Bet, type Deliverable, type Entry } from '../src/core/types';

const SEED: State = State.parse(JSON.parse(readFileSync(new URL('../examples/seed-state.json', import.meta.url), 'utf8')));
const bet: Bet = {
  id: 'B-NEW', kind: 'outcome', rootId: 'G1', targetNodeId: 'P1', scopeNodeIds: ['P1', 'F1'],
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
  row('D-NEW-F', '', { kind: 'flow', steps: [], solutions: [] }),
  row('D-NEW-A', 'An ask that shows whether they come back', { kind: 'cta', ask: '', behaviorToObserve: '' }),
];
const proposalEntry: Entry = {
  id: 'E1', seq: 1, at: '2026-12-06T10:00:00Z', scope: { betId: 'B-NEW' }, actor: 'bm-new',
  data: { kind: 'report', from: { sessionId: 'bm-new', role: 'bet-manager', betId: 'B-NEW' }, payload: { kind: 'bet_proposal', bet, deliverables: rows, reason: 'rant in pane 2' } },
};
const prompt = () => 'PROMPT';
const noop = () => {};

describe('BetList shows a just-proposed bet before it is committed', () => {
  it('lists it with its hypothesis and one-liners, selectable', () => {
    const s: State = { ...structuredClone(SEED), bets: [], deliverables: [], entries: [proposalEntry] };
    const html = renderToStaticMarkup(<BetList state={s} filter="active" setFilter={noop} selectedBetId={null} selectBet={noop} prompt={prompt} selectedNodeId={null} />);
    expect(html).toContain('Peers get their idea out');
    expect(html).toContain('proposed');
    expect(html).toContain(bet.hypothesis);
    expect(html).toContain('Two peers with a real writing task');
    expect(html).toContain('flow'); // a row with no one-liner shows its kind
    expect(html).not.toContain('No bets yet');
  });
  it('lists proposals beside committed bets (concurrent bets)', () => {
    const s: State = { ...structuredClone(SEED), entries: [proposalEntry] };
    const html = renderToStaticMarkup(<BetList state={s} filter="active" setFilter={noop} selectedBetId={null} selectBet={noop} prompt={prompt} selectedNodeId={null} />);
    expect(html).toContain('Peers get their idea out');
    expect(html).toContain(SEED.bets[0].title);
  });
});

describe('bet header: one-liner hypothesis and deliverables', () => {
  it('a proposed bet view shows them with its copy prompts', () => {
    const s: State = { ...structuredClone(SEED), entries: [proposalEntry] };
    const html = renderToStaticMarkup(<ProposedBetView state={s} p={selectProposedBets(s)[0]} prompt={prompt} />);
    expect(html).toContain(bet.hypothesis);
    for (const d of rows.filter((r) => r.title)) expect(html).toContain(d.title);
    expect(html).toContain('no one-liner yet');
    expect(html).toContain('Copy exploration prompt');
    expect(html).toContain('Turn rant into a usable intent brief'); // scope node by title
  });
  it('a committed bet header lists each deliverable one-liner and its status', () => {
    const html = renderToStaticMarkup(<table><tbody><BetHeaderRows bet={bet} claim={bet.outcome} deliverables={rows} target="Clarify intent" scope={[]} /></tbody></table>);
    expect(html).toContain('Hypothesis');
    expect(html).toContain('Deliverables');
    expect(html).toContain('An ask that shows whether they come back');
    expect(html).toContain('exploring');
  });
});

describe('bet header: target and scope', () => {
  it('a committed bet does not repeat its target in the scope list', () => {
    const html = renderToStaticMarkup(<BetView state={SEED} betId="B-QUEST" prompt={prompt} selectBet={noop} />);
    const kv = html.slice(html.indexOf('Target / scope'), html.indexOf('Due'));
    expect(kv.match(/Clarify intent with low effort/g)).toHaveLength(1);
    expect(kv).toContain('Turn rant into a usable intent brief');
  });
});
