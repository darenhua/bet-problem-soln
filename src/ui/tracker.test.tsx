// Flow 3: the page's outcome bet tracker, rendered to static markup (no DOM library in the deps).
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import seed from '../../examples/seed-state.json';
import { State as StateSchema, type State } from '../core/types';
import { BetTracker } from './BetTracker';

const t = (id: string) => ({ id, url: `https://linear.app/daren-dream/issue/${id}/x`, title: `ticket ${id}`, nodeIds: ['F1'] });
function state(): State {
  const s = StateSchema.parse(structuredClone(seed));
  s.bets = s.bets.map((b) => (b.id === 'B-SAT' ? {
    ...b,
    linearInitiative: { id: 'init-1', url: 'https://linear.app/daren-dream/initiative/b-sat', name: 'B-SAT · faithful writing' },
    exploreProject: { id: 'P-DRE-3', url: 'https://linear.app/daren-dream/project/explore', name: 'B-SAT · explore' },
    exploreTickets: [t('DRE-20')],
    resultsSheetUrl: 'https://claude.ai/artifact/sheet-1',
  } : b));
  s.deliverables = s.deliverables.map((d) => (d.id === 'D-FLOW' ? {
    ...d, title: 'One flow a peer walks', status: 'implementing' as const,
    linearProject: { id: 'P-DRE-2', url: 'https://linear.app/daren-dream/project/flow', name: 'D-FLOW · the flow' }, tickets: [t('DRE-21'), t('DRE-22')],
  } : d));
  s.entries = [{
    id: 'E-1', seq: 1, at: '2026-12-05T10:00:00Z', scope: { betId: 'B-SAT', deliverableId: 'D-FLOW' }, actor: 's',
    data: { kind: 'report', from: { sessionId: 's', role: 'execution', betId: 'B-SAT', deliverableId: 'D-FLOW' }, payload: { kind: 'ticket_state', before: null, after: { id: 'DRE-21', stateId: 'd', name: 'Done', type: 'completed', updatedAt: '2026-12-05T10:00:00Z' } } },
  }];
  s.revision = 1;
  return s;
}
const html = (s: State, betId = 'B-SAT') => renderToStaticMarkup(createElement(BetTracker, { state: s, betId, cells: (id: string) => ({ actions: `prompt for ${id}` }) }));

describe('BetTracker (page)', () => {
  it('shows the initiative, results sheet and explore project links, with explore tickets', () => {
    const h = html(state());
    expect(h).toContain('href="https://linear.app/daren-dream/initiative/b-sat"');
    expect(h).toContain('B-SAT · faithful writing');
    expect(h).toContain('href="https://claude.ai/artifact/sheet-1"');
    expect(h).toContain('href="https://linear.app/daren-dream/project/explore"');
    expect(h).toContain('>DRE-20</a>');
  });

  it('shows one pipeline row per deliverable: one-liner, current status step, project link, nested tickets with latest status, done/total', () => {
    const h = html(state());
    const row = h.slice(h.indexOf('data-deliverable="D-FLOW"'), h.indexOf('</tr>', h.indexOf('data-deliverable="D-FLOW"')));
    expect(row).toContain('<strong>One flow a peer walks</strong>');
    expect(row).toMatch(/<li class="current" aria-current="step">implementing<\/li>/);
    expect(row).toContain('href="https://linear.app/daren-dream/project/flow"');
    expect(row).toMatch(/<strong>1\/2<\/strong> done/);
    expect(row).toMatch(/>DRE-21<\/a> ticket DRE-21<div class="small">Done <span class="muted">\(completed\)/);
    expect(row).toMatch(/>DRE-22<\/a> ticket DRE-22<div class="small"><span class="muted">no observed status/);
    expect(row).toContain('next: do each ticket (1 left)');
    expect(row).toContain('prompt for D-FLOW');
    // scripts/page-ticket-status.mjs finds a ticket as `table.rows li` holding its link.
    expect(h).toMatch(/<table class="rows">[\s\S]*<li class="ticket ticket-completed"><a href="https:\/\/linear.app\/daren-dream\/issue\/DRE-21\/x"/);
    const person = h.slice(h.indexOf('data-deliverable="D-PERSON"'));
    expect(person).toMatch(/no one-liner yet/);
    expect(person).toMatch(/<li class="current" aria-current="step">exploring<\/li>/);
  });

  it('a bet with no links says what is missing', () => {
    const h = html(StateSchema.parse(structuredClone(seed)));
    expect(h).toContain('no Linear initiative linked');
    expect(h).toContain('no results sheet');
    expect(html(state(), 'B-NOPE')).toBe('');
  });
});
