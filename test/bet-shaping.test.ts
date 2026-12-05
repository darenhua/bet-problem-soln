// Flow 2: construct the bet. A bet starts as a vague one-liner hypothesis with one-liner deliverables (all
// exploring); the tree manager commits it; exploration sharpens it through plan_patch reports. These tests pin
// what the reducer accepts at submit time for bet_proposal / plan_patch, so a bet manager learns at once that a
// report can never be committed, instead of the tree manager failing later.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { reduce } from '../src/core/reduce';
import { OrgError, State, type ApplyMeta, type Bet, type Binding, type Command, type Deliverable, type Report } from '../src/core/types';

const SEED: State = State.parse(JSON.parse(readFileSync(new URL('../examples/seed-state.json', import.meta.url), 'utf8')));
const TM: Binding = { sessionId: 'tm-1', role: 'tree-manager' };
const BM_NEW: Binding = { sessionId: 'bm-new', role: 'bet-manager', betId: 'B-NEW' };
const BM_SAT: Binding = { sessionId: 'bm-sat', role: 'bet-manager', betId: 'B-SAT' };

let n = 0;
const meta = (): ApplyMeta => ({ at: '2026-12-06T10:00:00.000Z', newId: (p) => `${p}-${++n}` });
const submitAs = (s: State, actor: Binding, payload: Report, scope = actor.betId ? { betId: actor.betId } : {}) =>
  reduce(s, { actor, requestId: `r-${++n}`, commands: [{ type: 'submit', scope, payload }] }, meta());
const applyTM = (s: State, commands: Command[]) => reduce(s, { actor: TM, requestId: `r-${++n}`, expectedRevision: s.revision, commands }, meta());
const rejects = (fn: () => unknown, code: OrgError['code'], match?: RegExp) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(OrgError);
    expect((e as OrgError).code).toBe(code);
    if (match) expect(`${(e as OrgError).message} ${(e as OrgError).details.join(' ')}`).toMatch(match);
    return;
  }
  throw new Error(`expected OrgError(${code})`);
};

// A vague, just-shaped outcome bet: a one-line hypothesis, an empty protocol, and one-liner rows with empty specs.
const oneLinerBet: Bet = {
  id: 'B-NEW', kind: 'outcome', rootId: 'G1', targetNodeId: 'P1', scopeNodeIds: ['P1'],
  title: 'Peers get their idea out', hypothesis: 'A rant-first flow helps a peer say what they mean.', outcome: 'A peer ships writing they recognise as theirs.',
  protocol: { task: '', baseline: '', successCriterion: '', questions: [], metrics: [] },
  dueAt: null, phase: 'explore', planVersion: 1, startSeq: 0, nextAction: 'Explore what the experiment needs.', review: null,
  linearInitiative: null, exploreProject: null, exploreTickets: [], resultsSheetUrl: null,
};
const row = (id: string, title: string, spec: Deliverable['spec'], extra: Partial<Deliverable> = {}): Deliverable => ({
  id, betId: 'B-NEW', title, linearProject: null, spec, acceptance: [], status: 'exploring', tickets: [], selectedArtifactIds: [], readyEvidenceIds: [], ...extra,
});
const oneLinerRows: Deliverable[] = [
  row('D-NEW-P', 'Two peers with a real writing task', { kind: 'person', audience: '', candidate: '', outreach: '', sessionTime: null }),
  row('D-NEW-C', 'A way to show what changes for them', { kind: 'communication', understand: '', feel: '', story: '', format: '' }),
  row('D-NEW-F', 'A rant-to-draft flow they can use', { kind: 'flow', steps: [], solutions: [] }),
  row('D-NEW-A', 'An ask that shows whether they would come back', { kind: 'cta', ask: '', behaviorToObserve: '' }),
];
const proposal = (deliverables = oneLinerRows, bet: Bet = oneLinerBet): Report => ({ kind: 'bet_proposal', bet, deliverables, reason: 'user rant in pane 2' });

describe('flow 2: a bet proposed with only one-liners', () => {
  it('is accepted at submit and commits with empty spec fields, acceptance and protocol', () => {
    const s1 = submitAs(SEED, BM_NEW, proposal()).state;
    const reportId = s1.entries.at(-1)!.id;
    const s2 = applyTM(s1, [
      { type: 'bet.put', value: oneLinerBet, reason: 'accept proposal', sourceIds: [reportId] },
      ...oneLinerRows.map((d): Command => ({ type: 'deliverable.put', value: d, reason: 'accept proposal', sourceIds: [reportId] })),
      { type: 'ack', reportId, disposition: 'applied', summary: 'B-NEW committed' },
    ]).state;
    expect(s2.bets.find((b) => b.id === 'B-NEW')!.planVersion).toBe(1);
    expect(s2.deliverables.filter((d) => d.betId === 'B-NEW').map((d) => d.title)).toEqual(oneLinerRows.map((d) => d.title));
  });

  it('two bet managers can propose concurrently, one supporting a row of the other still-pending proposal', () => {
    const s1 = submitAs(SEED, BM_NEW, proposal()).state;
    const out: Bet = { ...oneLinerBet, id: 'B-OUT', kind: 'output', outputGoal: 'a rough flow prototype', supportsDeliverableId: 'D-NEW-F' } as Bet;
    delete (out as { outcome?: string }).outcome;
    const bm2: Binding = { sessionId: 'bm-out', role: 'bet-manager', betId: 'B-OUT' };
    const s2 = submitAs(s1, bm2, proposal([{ ...row('D-OUT', 'A clickable rant-to-draft prototype', { kind: 'artifact', desiredOutput: '', approach: '', format: '' }), betId: 'B-OUT' }], out)).state;
    expect(s2.entries.filter((e) => e.data.kind === 'report')).toHaveLength(2);
  });
});

describe('flow 2: bet_proposal ingress rejects what the tree manager could never commit', () => {
  it('an outcome proposal missing one of person/communication/flow/cta', () => {
    rejects(() => submitAs(SEED, BM_NEW, proposal(oneLinerRows.slice(0, 3))), 'invalid', /cta/);
  });

  it('an output proposal without an artifact row', () => {
    const out = { ...oneLinerBet, kind: 'output', outputGoal: 'x', supportsDeliverableId: null } as Bet;
    delete (out as { outcome?: string }).outcome;
    rejects(() => submitAs(SEED, BM_NEW, proposal([oneLinerRows[0]], out)), 'invalid', /artifact/);
  });

  it('a row that is not exploring without its Linear project and tickets', () => {
    const rows = oneLinerRows.map((d, i) => (i === 0 ? { ...d, status: 'implementing' as const } : d));
    rejects(() => submitAs(SEED, BM_NEW, proposal(rows)), 'invalid', /exploring/);
  });

  it('a target or scope node that does not exist or sits under another root', () => {
    rejects(() => submitAs(SEED, BM_NEW, proposal(oneLinerRows, { ...oneLinerBet, targetNodeId: 'NOPE' })), 'invalid', /NOPE/);
    rejects(() => submitAs(SEED, BM_NEW, proposal(oneLinerRows, { ...oneLinerBet, rootId: 'P1' })), 'invalid', /root/);
  });

  it('a row id that already belongs to another bet', () => {
    const rows = oneLinerRows.map((d, i) => (i === 0 ? { ...d, id: 'D-PERSON' } : d));
    rejects(() => submitAs(SEED, BM_NEW, proposal(rows)), 'invalid', /D-PERSON/);
  });

  it('a proposal that is already closed or reviewed', () => {
    rejects(() => submitAs(SEED, BM_NEW, proposal(oneLinerRows, { ...oneLinerBet, phase: 'closed' })), 'invalid', /explore/);
  });
});

describe('flow 2: plan_patch ingress', () => {
  const sat = () => SEED.deliverables.find((d) => d.id === 'D-PERSON')!;
  const patch = (deliverables: Deliverable[], basePlanVersion = 1, p: Record<string, unknown> = {}): Report =>
    ({ kind: 'plan_patch', basePlanVersion, patch: p, deliverables, reason: 'exploration', refs: [] });

  it('sharpening a one-liner on the current plan is accepted', () => {
    expect(() => submitAs(SEED, BM_SAT, patch([{ ...sat(), title: 'One peer with a real writing task this week' }]))).not.toThrow();
  });

  it('on a bet that is still a pending proposal: says to resubmit the bet_proposal', () => {
    const s1 = submitAs(SEED, BM_NEW, proposal()).state;
    rejects(() => submitAs(s1, BM_NEW, patch([{ ...oneLinerRows[0], title: 'sharper' }])), 'invalid', /pending bet_proposal/);
  });

  it('a row of another bet', () => {
    rejects(() => submitAs(SEED, BM_SAT, patch([SEED.deliverables.find((d) => d.id === 'D-QUEST')!])), 'invalid', /D-QUEST/);
  });

  it('a row id taken by another bet, relabelled with this bet id', () => {
    rejects(() => submitAs(SEED, BM_SAT, patch([{ ...SEED.deliverables.find((d) => d.id === 'D-QUEST')!, betId: 'B-SAT' }])), 'invalid', /D-QUEST/);
  });

  it('a basePlanVersion from the future', () => {
    rejects(() => submitAs(SEED, BM_SAT, patch([{ ...sat(), title: 'x' }], 7)), 'invalid', /planVersion/);
  });

  it('a row leaving exploring without its Linear project and tickets', () => {
    rejects(() => submitAs(SEED, BM_SAT, patch([{ ...sat(), status: 'implementing' }])), 'invalid', /exploring/);
  });

  it('an outcome bet leaving explore without its results sheet', () => {
    rejects(() => submitAs(SEED, BM_SAT, patch([], 1, { phase: 'execute' })), 'invalid', /results sheet/);
  });
});
