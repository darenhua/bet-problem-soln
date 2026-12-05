// The outcome bet tracker (flow 3): the bet's Linear initiative, results sheet and explore project, then one pipeline row
// per deliverable (one-liner, exploring → implementing → ready, Linear project, its tickets nested with their latest
// Linear status, done/total). Read-only; all derivation is selectBetTracker in core/select.ts.
import type { ReactNode } from 'react';
import type { State } from '../core/types';
import { PIPELINE, selectBetTracker, type TicketView, type UnlinkedTicket } from '../core/select';

const ext = { target: '_blank', rel: 'noopener noreferrer' } as const;
const Ext = ({ href, children }: { href: string; children: ReactNode }) =>
  /^https?:\/\//.test(href) ? <a href={href} {...ext}>{children}</a> : <span>{children} <code className="path">{href}</code></span>;

function Tickets({ tickets, unlinked, done, total }: { tickets: TicketView[]; unlinked: UnlinkedTicket[]; done: number; total: number }) {
  if (!tickets.length && !unlinked.length) return <span className="muted">none</span>;
  return (
    <>
      {tickets.length > 0 && <div className="small progress" aria-label={`${done} of ${total} tickets done`}><strong>{done}/{total}</strong> done</div>}
      <ul className="plain tickets">
        {tickets.map((t) => (
          <li key={t.id} className={`ticket ticket-${t.latest?.type ?? 'unobserved'}`}>
            <a href={t.url} {...ext}>{t.id}</a> {t.title}
            <div className="small">{t.latest ? <>{t.latest.name} <span className="muted">({t.latest.type})</span></> : <span className="muted">no observed status</span>}
              {t.reportPending && <span className="warn"> · report pending</span>}
              {t.workReportMissing && <span className="err"> · work report missing</span>}
            </div>
          </li>
        ))}
        {unlinked.map((u) => (
          <li key={u.ticketId} className="ticket unlinked">
            {u.uri ? <a href={u.uri} {...ext}>{u.ticketId}</a> : u.ticketId} <span className="warn small">in the project, not linked yet ({u.reportId})</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function Pipeline({ status }: { status: (typeof PIPELINE)[number] }) {
  const at = PIPELINE.indexOf(status);
  return (
    <ol className="pipeline" aria-label={`pipeline: ${status}`}>
      {PIPELINE.map((p, i) => <li key={p} className={i < at ? 'past' : i === at ? 'current' : 'future'} aria-current={i === at ? 'step' : undefined}>{p}</li>)}
    </ol>
  );
}

export type TrackerCells = { evidence?: ReactNode; actions?: ReactNode };

/** `cells(rowId)` adds the BetView's own columns (adopted artifacts / evidence, role prompts) to each row. */
export function BetTracker({ state, betId, cells }: { state: State; betId: string; cells?: (deliverableId: string) => TrackerCells }) {
  const tr = selectBetTracker(state, betId);
  if (!tr) return null;
  return (
    <section className="tracker" aria-label="Outcome bet tracker">
      <h3>Tracker</h3>
      <table className="kv tracker-links">
        <tbody>
          <tr><th scope="row">Linear initiative</th><td>{tr.initiative ? <Ext href={tr.initiative.url}>{tr.initiative.name || tr.initiative.id}</Ext> : <span className="muted">not linked</span>}</td></tr>
          <tr><th scope="row">Results sheet</th><td>{tr.resultsSheetUrl ? <Ext href={tr.resultsSheetUrl}>empty results sheet</Ext> : <span className={tr.kind === 'outcome' ? 'warn' : 'muted'}>none yet</span>}</td></tr>
          <tr><th scope="row">Explore project</th><td>
            {tr.exploreProject ? <Ext href={tr.exploreProject.url}>{tr.exploreProject.name || tr.exploreProject.id}</Ext> : <span className="muted">not linked</span>}
            {(tr.explore.tickets.length > 0 || tr.explore.unlinked.length > 0) && <div className="explore-tickets"><Tickets {...tr.explore} /></div>}
          </td></tr>
          <tr><th scope="row">Pipeline</th><td className="small">{tr.pipeline.exploring} exploring · {tr.pipeline.implementing} implementing · {tr.pipeline.ready} ready</td></tr>
        </tbody>
      </table>
      {tr.gaps.length > 0 && <ul className="plain gaps">{tr.gaps.map((g) => <li key={g} className="warn small">{g}</li>)}</ul>}
      <div className="table-wrap">
        <table className="rows">
          <thead><tr><th>Deliverable</th><th>Status</th><th>Linear project</th><th>Tickets</th><th>Artifacts / evidence</th><th>Prompts</th></tr></thead>
          <tbody>
            {tr.rows.map((r) => {
              const c = cells?.(r.id) ?? {};
              return (
                <tr key={r.id} data-deliverable={r.id}>
                  <td>{r.oneLiner ? <strong>{r.oneLiner}</strong> : <span className="muted">no one-liner yet — {r.summary}</span>}<div className="muted small">{r.kind} · {r.id}</div></td>
                  <td><Pipeline status={r.status} /><div className="small muted">next: {r.next}</div></td>
                  <td>{r.project ? <Ext href={r.project.url}>{r.project.name || r.project.id}</Ext> : <span className="muted">none</span>}</td>
                  <td><Tickets tickets={r.tickets} unlinked={r.unlinked} done={r.done} total={r.total} /></td>
                  <td className="small">{c.evidence ?? <span className="muted">none</span>}</td>
                  <td>{c.actions ?? null}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
