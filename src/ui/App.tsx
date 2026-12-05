// One page (SPEC §7): App + Tree + BetList + BetView. Read-only: the only backend call is GET /state.
// All derivation lives in core/select.ts; this file only renders and copies prompts.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ArtifactRef, Bet, Deliverable, State } from '../core/types';
import {
  diffValueText, entrySnippet, observationText, renderStartPrompt, selectBetDiff, selectBets, selectBetView, selectFollowups, selectPending, selectProposedBets, selectTree,
  type BetFilter, type BetView as BetViewModel, type PromptInput, type ProposedBet, type TreeRow,
} from '../core/select';
import { STAGE_LADDER, belowText, selectProgress, treeStageText, type NodeProgress } from '../core/progress';
import { BetTracker } from './BetTracker';

/** `instance` identifies the server process; older servers omit it (docs/CONTRACTS.md GET /state). */
type StateResponse = { state: State; spool: number; workspace?: string; instance?: string; orgBin?: string };
type Workspace = {
  status: 'loading' | 'error' | 'ready';
  data: StateResponse | null;
  /** Bumps when the server instance changes, so the page remounts from the fresh state. */
  generation: number;
  error: string | null;
  lastRefresh: Date | null;
  stale: boolean;
  selectedNodeId: string | null;
  selectNode: (id: string | null) => void;
  selectedBetId: string | null;
  selectBet: (id: string | null) => void;
  filter: BetFilter;
  setFilter: (f: BetFilter) => void;
};

const POLL_MS = 1000;
const STALE_MS = 5000;
const WORKSPACE_PLACEHOLDER = '<workspace>';

/**
 * Polls GET /state every second and holds the page's selection. The poll is conditional (since/spool, plus instance
 * when the server reports one): a 304 only means "unchanged" for the same server instance, so a restarted server whose
 * revision happens to match still answers 200, and a new instance drops the cached state.
 */
export function useWorkspace(): Workspace {
  const [data, setData] = useState<StateResponse | null>(null);
  const [generation, setGeneration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [selectedNodeId, selectNode] = useState<string | null>(null);
  const [selectedBetId, selectBet] = useState<string | null>(null);
  const [filter, setFilter] = useState<BetFilter>('active');
  const revision = useRef<number | null>(null);
  const spool = useRef<number>(0);
  const instance = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    let busy = false;
    const tick = async () => {
      setNow(Date.now());
      if (busy) return;
      busy = true;
      try {
        const q = revision.current === null ? ''
          : `?since=${revision.current}&spool=${spool.current}${instance.current !== null ? `&instance=${encodeURIComponent(instance.current)}` : ''}`;
        const res = await fetch(`/state${q}`, { cache: 'no-store' });
        if (!alive) return;
        if (res.status === 304) {
          setError(null);
          setLastRefresh(new Date());
        } else if (res.ok) {
          const body = (await res.json()) as StateResponse;
          if (!alive) return;
          const next = typeof body.instance === 'string' && body.instance ? body.instance : null;
          if (instance.current !== null && next !== instance.current) {
            // Another server process: nothing cached from the old one applies. Replace the state with this body and
            // remount the page (new key) so no view or copy-prompt state carries over from the old instance.
            setGeneration((g) => g + 1);
          }
          instance.current = next;
          revision.current = body.state.revision;
          spool.current = body.spool;
          setData(body);
          setError(null);
          setLastRefresh(new Date());
        } else {
          setError(`GET /state answered ${res.status}`);
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      } finally {
        busy = false;
      }
    };
    void tick();
    const t = setInterval(tick, POLL_MS);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const stale = !!lastRefresh && now - lastRefresh.getTime() > STALE_MS;
  const status: Workspace['status'] = data ? 'ready' : error ? 'error' : 'loading';
  return { status, data, generation, error, lastRefresh, stale, selectedNodeId, selectNode, selectedBetId, selectBet, filter, setFilter };
}

// ---------------------------------------------------------------- helpers (render-only)

async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A copy button that writes a real role prompt; if the clipboard is unavailable it shows the text selected in a textarea. */
function CopyPrompt({ label, text }: { label: string; text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (state === 'manual') area.current?.select();
    if (state === 'copied') {
      const t = setTimeout(() => setState('idle'), 2000);
      return () => clearTimeout(t);
    }
  }, [state]);
  return (
    <span className="copy">
      <button type="button" onClick={async () => setState((await copyText(text)) ? 'copied' : 'manual')}>{label}</button>
      {state === 'copied' && <span className="copy-status" role="status">Copied</span>}
      {state === 'manual' && (
        <span className="copy-manual">
          <span className="copy-status" role="status">Clipboard unavailable: select and copy</span>
          <textarea ref={area} readOnly value={text} rows={Math.min(14, text.split('\n').length + 1)} aria-label={`${label} text`} />
          <button type="button" className="link" onClick={() => setState('idle')}>Close</button>
        </span>
      )}
    </span>
  );
}

const Badge = ({ children, tone }: { children: ReactNode; tone?: string }) => <span className={`badge ${tone ? `badge-${tone}` : ''}`}>{children}</span>;

function Ref({ r }: { r: ArtifactRef }) {
  const label = `${r.label}${r.version ? ` (${r.version})` : ''}`;
  if (/^https?:\/\//.test(r.uri)) return <a href={r.uri} target="_blank" rel="noopener noreferrer">{label}</a>;
  return <span>{label}: <code className="path">{r.uri}</code></span>;
}

const Field = ({ label, value }: { label: string; value: ReactNode }) =>
  value === '' || value === null || value === undefined ? null : (<><dt>{label}</dt><dd>{value}</dd></>);

// ---------------------------------------------------------------- App

export function App() {
  const ws = useWorkspace();
  const { status, data, error, lastRefresh, stale } = ws;
  const state = data?.state ?? null;
  const workspacePath = data?.workspace || WORKSPACE_PLACEHOLDER;
  // Older servers do not report orgBin: renderStartPrompt then falls back to `bin/org`.
  const orgBin = typeof data?.orgBin === 'string' && data.orgBin ? data.orgBin : undefined;
  const prompt = useCallback((input: Omit<PromptInput, 'workspacePath' | 'orgBin'>) => (state ? renderStartPrompt(state, { ...input, workspacePath, ...(orgBin ? { orgBin } : {}) }) : ''), [state, workspacePath, orgBin]);

  const pending = state ? selectPending(state).length : 0;
  const followups = state ? selectFollowups(state).length : 0;

  return (
    <div className="app">
      <header className="topbar">
        <h1>Organizer</h1>
        <div className="conn" aria-live="polite">
          {status === 'loading' && <span>Loading state…</span>}
          {lastRefresh && <span>last update {lastRefresh.toLocaleTimeString()}</span>}
          {state && <span>rev {state.revision}</span>}
          {state && <span className={pending ? 'warn' : ''}>{pending} pending</span>}
          {followups > 0 && <span className="warn">{followups} need follow-up</span>}
          {!!data?.spool && <span className="warn">{data.spool} spooled</span>}
          {(stale || error) && <span className="err">{error ? `error: ${error}` : 'stale'}{data ? ' (showing last state)' : ''}</span>}
        </div>
      </header>
      {status === 'error' && !data && (
        <main className="message"><p>Could not read <code>GET /state</code>: {error}. Retrying every second; start the server with <code>bin/org serve</code>.</p></main>
      )}
      {state && (
        <main className="layout" key={ws.generation}>
          <Tree state={state} selectedNodeId={ws.selectedNodeId} selectNode={ws.selectNode} selectBet={ws.selectBet} prompt={prompt} />
          <div className="right">
            <BetList state={state} filter={ws.filter} setFilter={ws.setFilter} selectedBetId={ws.selectedBetId} selectBet={ws.selectBet} prompt={prompt} selectedNodeId={ws.selectedNodeId} />
            {ws.selectedBetId && <BetView key={ws.selectedBetId} state={state} betId={ws.selectedBetId} prompt={prompt} selectBet={ws.selectBet} />}
          </div>
        </main>
      )}
      {workspacePath === WORKSPACE_PLACEHOLDER && state && (
        <footer className="note">The server did not report its workspace path; prompts show <code>{WORKSPACE_PLACEHOLDER}</code>. Replace it with the absolute path after pasting.</footer>
      )}
    </div>
  );
}

type PromptFn = (input: Omit<PromptInput, 'workspacePath' | 'orgBin'>) => string;

// ---------------------------------------------------------------- Tree

/** A node's own position on the stage ladder (open → verified): filled steps up to its stage, none when off the ladder. */
function StageSteps({ stage, p }: { stage: string; p: NodeProgress }) {
  const label = p.rung === null ? `stage ${stage}, off the ladder` : `stage ${stage}, step ${p.rung} of ${STAGE_LADDER.length}`;
  return (
    <span className="steps" role="img" aria-label={label} title={label}>
      {STAGE_LADDER.map((s, i) => <span key={s} className={`step ${p.rung !== null && i < p.rung ? `on stage-${stage}` : ''}`} />)}
    </span>
  );
}

export function Tree({ state, selectedNodeId, selectNode, selectBet, prompt }: {
  state: State; selectedNodeId: string | null; selectNode: (id: string | null) => void; selectBet: (id: string) => void; prompt: PromptFn;
}) {
  const rows = selectTree(state);
  const byId = new Map(rows.map((r) => [r.node.id, r]));
  const roots = rows.filter((r) => r.depth === 0);
  const selected = selectedNodeId ? byId.get(selectedNodeId) : undefined;
  // How far along: each node's own rung plus what its descendants reached (counts only, SPEC §3.1).
  const progress = selectProgress(state);

  const renderNode = (r: TreeRow): ReactNode => {
    const head = (
      <button type="button" className={`node-btn ${r.node.id === selectedNodeId ? 'selected' : ''}`} aria-pressed={r.node.id === selectedNodeId} onClick={() => selectNode(r.node.id)}>
        <span className="node-title">{r.node.title}</span>
        <span className="node-meta"><Badge>{r.node.kind}</Badge> <Badge tone={`stage-${r.stage}`}>{r.stage}</Badge> <StageSteps stage={r.stage} p={progress.get(r.node.id)!} />{r.directBets.length > 0 && <Badge tone="bet">{r.directBets.length} bet{r.directBets.length > 1 ? 's' : ''}</Badge>}</span>
        {r.childIds.length > 0 && <span className="node-below muted">below: {belowText(progress.get(r.node.id)!)}</span>}
      </button>
    );
    if (!r.childIds.length) return <li key={r.node.id} className="leaf">{head}</li>;
    return (
      <li key={r.node.id}>
        <details open>
          <summary>{head}</summary>
          <ul>{r.childIds.map((id) => byId.get(id)).filter((x): x is TreeRow => !!x).map(renderNode)}</ul>
        </details>
      </li>
    );
  };

  return (
    <section className="pane tree" aria-labelledby="tree-h">
      <details open className="collapse">
        <summary><h2 id="tree-h">Master plan</h2></summary>
        {rows.length === 0 ? (
          <div className="empty">
            <p>No tree yet. Start one tree-manager session, paste this prompt, then paste your rant.</p>
            <CopyPrompt label="Copy tree-manager seed prompt" text={prompt({ role: 'tree-manager', purpose: 'seed' })} />
          </div>
        ) : (
          <>
            <p className="tree-summary">{rows.length} nodes: {treeStageText(state)}</p>
            <div className="actions">
              <CopyPrompt label="Copy tree-manager prompt" text={prompt({ role: 'tree-manager', purpose: 'reconcile' })} />
              <span className="muted hint">Starts or resumes pane 1: reconcile reports, correct the tree, or &ldquo;read my codebase at &lt;path&gt;&rdquo;.</span>
            </div>
            <ul className="outline">{roots.map(renderNode)}</ul>
          </>
        )}
        {selected && (
          <article className="detail" aria-labelledby="node-h">
            <h3 id="node-h">{selected.node.title} <small className="muted">{selected.node.id}</small></h3>
            <p><Badge>{selected.node.kind}</Badge> <Badge tone={`stage-${selected.stage}`}>{selected.stage}</Badge></p>
            <ol className="ladder" aria-label="Stage ladder">
              {STAGE_LADDER.map((s) => <li key={s} className={s === selected.stage ? `current stage-${s}` : ''} {...(s === selected.stage ? { 'aria-current': 'step' as const } : {})}>{s}</li>)}
            </ol>
            {selected.childIds.length > 0 && <p className="muted">Below this node ({progress.get(selected.node.id)!.belowTotal}): {belowText(progress.get(selected.node.id)!)}. A parent's stage moves only on its own evidence.</p>}
            <dl>
              <Field label="Problem" value={selected.node.problem} />
              <Field label="Rationale" value={selected.node.rationale} />
              <Field label="Context" value={selected.node.context} />
              <Field label="Candidate solution" value={selected.node.candidateSolution || <span className="muted">none yet</span>} />
              <Field label="Criterion" value={selected.node.criterion} />
              <Field label="Verification scope" value={selected.node.verificationScope} />
              <Field label="Evidence" value={selected.evidence.length ? (
                <ul>{selected.evidence.map((e) => <li key={e.id}><code>{e.id}</code> {e.missing ? <span className="err">missing entry</span> : e.snippet}</li>)}</ul>
              ) : <span className="muted">no evidence entries</span>} />
              <Field label="Depends on" value={selected.dependencies.length ? (
                <ul>{selected.dependencies.map((d) => <li key={d.id}><button type="button" className="link" onClick={() => selectNode(d.id)}>{d.title ?? d.id}</button>{d.title === null && <span className="err"> (missing)</span>}</li>)}</ul>
              ) : null} />
              <Field label="Needed by" value={selected.dependents.length ? (
                <ul>{selected.dependents.map((d) => <li key={d.id}><button type="button" className="link" onClick={() => selectNode(d.id)}>{d.title}</button></li>)}</ul>
              ) : null} />
              <Field label="Bets" value={selected.directBets.length || selected.ancestorBets.length ? (
                <ul>{[...selected.directBets, ...selected.ancestorBets].map((b) => (
                  <li key={b.betId}><button type="button" className="link" onClick={() => selectBet(b.betId)}>{b.title}</button> <span className="muted">{b.kind}, {b.phase}, {b.relation.replace('-', ' ')}</span></li>
                ))}</ul>
              ) : <span className="muted">none</span>} />
            </dl>
            <div className="actions">
              <CopyPrompt label="Copy tree correction prompt" text={prompt({ role: 'tree-manager', purpose: 'correction', nodeId: selected.node.id })} />
              <CopyPrompt label="Copy new-bet prompt" text={prompt({ role: 'bet-manager', purpose: 'new-bet', nodeId: selected.node.id })} />
            </div>
          </article>
        )}
        {rows.length > 0 && !selected && <p className="muted hint">Select a node to see its detail and copy a correction or new-bet prompt.</p>}
      </details>
    </section>
  );
}

// ---------------------------------------------------------------- BetList

export function BetList({ state, filter, setFilter, selectedBetId, selectBet, prompt, selectedNodeId }: {
  state: State; filter: BetFilter; setFilter: (f: BetFilter) => void; selectedBetId: string | null; selectBet: (id: string) => void; prompt: PromptFn; selectedNodeId: string | null;
}) {
  const bets = selectBets(state, filter);
  const proposed = filter === 'closed' ? [] : selectProposedBets(state);
  const filters: BetFilter[] = ['active', 'closed', 'all'];
  return (
    <section className="pane bets" aria-labelledby="bets-h">
      <div className="pane-head">
        <h2 id="bets-h">Bets</h2>
        <div role="group" aria-label="Filter bets" className="seg">
          {filters.map((f) => <button key={f} type="button" aria-pressed={filter === f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f[0].toUpperCase() + f.slice(1)}</button>)}
        </div>
      </div>
      {state.nodes.length > 0 && (
        <div className="actions">
          <CopyPrompt label="Copy new bet-manager prompt" text={prompt({ role: 'bet-manager', purpose: 'new-bet', nodeId: selectedNodeId ?? undefined })} />
          {state.bets.some((b) => b.review?.nextBetContext) && <CopyPrompt label="Copy latest next-bet prompt" text={prompt({ role: 'bet-manager', purpose: 'next-bet' })} />}
        </div>
      )}
      {proposed.length > 0 && (
        <div className="proposed">
          <h3>Proposed <span className="muted small">— waiting for the tree manager to commit</span></h3>
          <ul className="plain">
            {proposed.map((p) => (
              <li key={p.bet.id} className={p.bet.id === selectedBetId ? 'selected' : ''}>
                <button type="button" className="link strong" aria-pressed={p.bet.id === selectedBetId} onClick={() => selectBet(p.bet.id)}>{p.bet.title}</button>{' '}
                <Badge tone={p.bet.kind}>{p.bet.kind}</Badge> <Badge tone="proposed">proposed</Badge>{' '}
                <span className="muted small">{p.bet.id} · {p.targetTitle ?? p.bet.targetNodeId} · report {p.reportId}{p.supersedes.length > 0 && ` (revises ${p.supersedes.join(', ')})`}</span>
                <div className="small">{p.bet.hypothesis || <span className="muted">no hypothesis yet</span>}</div>
                <div className="muted small">{p.deliverables.map((d) => d.title || d.spec.kind).join(' · ') || 'no deliverables'}</div>
                {p.followup && <div className="warn small">tree manager needs follow-up: {p.followup}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {state.bets.length === 0 ? (
        proposed.length === 0 && <p className="muted">No bets yet.</p>
      ) : bets.length === 0 ? (
        <p className="muted">No {filter} bets.</p>
      ) : (
        <div className="table-wrap">
          <table className="bet-table">
            <thead><tr><th>Bet</th><th>Kind</th><th>Phase</th><th>Target / scope</th><th>Due</th><th>Rows ready</th><th>Blockers</th></tr></thead>
            <tbody>
              {bets.map((b) => (
                <tr key={b.id} className={b.id === selectedBetId ? 'selected' : ''}>
                  <td><button type="button" className="link strong" aria-pressed={b.id === selectedBetId} onClick={() => selectBet(b.id)}>{b.title}</button>{b.parentBetId && <div className="muted small">supports {b.supportsDeliverableId} of {b.parentBetId}</div>}{b.pendingCount > 0 && <div className="warn small">{b.pendingCount} report{b.pendingCount > 1 ? 's' : ''} pending</div>}</td>
                  <td><Badge tone={b.kind}>{b.kind}</Badge></td>
                  <td><Badge tone={`phase-${b.phase}`}>{b.phase}</Badge>{b.verdict && <div className="small">{b.verdict}</div>}</td>
                  <td className="small" title={b.scope.map((s) => s.title ?? s.id).join(', ')}>{b.targetTitle ?? b.targetNodeId}{b.scope.filter((s) => s.id !== b.targetNodeId).length > 0 && <span className="muted"> +{b.scope.filter((s) => s.id !== b.targetNodeId).length} in scope</span>}</td>
                  <td className="small">{b.dueAt ? new Date(b.dueAt).toLocaleString() : '—'}</td>
                  <td>{b.readiness.ready}/{b.readiness.total}<div className="muted small">{b.readiness.implementing} implementing</div></td>
                  <td className="small">{b.blockers.length ? <ul className="plain">{b.blockers.map((x, i) => <li key={i}>{x}</li>)}</ul> : <span className="muted">none</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- bet header (one-liners)

/** The bet's one-liners: hypothesis, claim, target/scope and one line per deliverable (title, else its kind). */
export function BetHeaderRows({ bet, claim, deliverables, target, scope }: { bet: Bet; claim: string; deliverables: Deliverable[]; target: string; scope: string[] }) {
  return (<>
    <tr><th scope="row">Hypothesis</th><td>{bet.hypothesis || <span className="muted">none yet</span>}</td></tr>
    <tr><th scope="row">{bet.kind === 'outcome' ? 'Anticipated outcome' : 'Output goal'}</th><td>{claim || <span className="muted">none yet</span>}</td></tr>
    <tr><th scope="row">Deliverables</th><td>{deliverables.length ? (
      <ul className="plain one-liners">{deliverables.map((d) => (
        <li key={d.id}>{d.title || <span className="muted">{d.spec.kind} (no one-liner yet)</span>} <span className="muted small">{d.spec.kind} · {d.id}</span> <Badge tone={`status-${d.status}`}>{d.status}</Badge></li>
      ))}</ul>
    ) : <span className="muted">none</span>}</td></tr>
    <tr><th scope="row">Target / scope</th><td><strong>{target}</strong>{scope.length > 0 && <span className="muted"> — {scope.join(', ')}</span>}</td></tr>
  </>);
}

/** A bet proposed but not yet committed: its one-liners and the prompts that move it on. */
export function ProposedBetView({ state, p, prompt }: { state: State; p: ProposedBet; prompt: PromptFn }) {
  const { bet } = p;
  const title = (id: string) => state.nodes.find((n) => n.id === id)?.title ?? id;
  return (
    <section className="pane betview" aria-labelledby="bet-h">
      <div className="pane-head">
        <h2 id="bet-h">{bet.title} <small className="muted">{bet.id}</small></h2>
        <span><Badge tone={bet.kind}>{bet.kind}</Badge> <Badge tone="proposed">proposed</Badge></span>
      </div>
      <p className="warn small">Proposed in report {p.reportId}{p.supersedes.length > 0 && ` (revises ${p.supersedes.join(', ')})`}; the tree manager has not committed it yet.{p.followup && ` It needs follow-up: ${p.followup}`}</p>
      <div className="actions">
        <CopyPrompt label="Copy exploration prompt" text={prompt({ role: 'bet-manager', purpose: 'explore', betId: bet.id })} />
        <CopyPrompt label="Copy manager reconcile prompt" text={prompt({ role: 'tree-manager', purpose: 'reconcile', betId: bet.id })} />
      </div>
      <table className="kv">
        <tbody>
          <BetHeaderRows bet={bet} claim={bet.kind === 'outcome' ? bet.outcome : bet.outputGoal} deliverables={p.deliverables} target={p.targetTitle ?? bet.targetNodeId} scope={bet.scopeNodeIds.filter((id) => id !== bet.targetNodeId).map(title)} />
          <tr><th scope="row">Why</th><td>{p.reason}</td></tr>
        </tbody>
      </table>
    </section>
  );
}

// ---------------------------------------------------------------- BetView

export function BetView({ state, betId, prompt, selectBet }: { state: State; betId: string; prompt: PromptFn; selectBet: (id: string) => void }) {
  const v: BetViewModel | null = selectBetView(state, betId);
  if (!v) {
    const p = selectProposedBets(state).find((x) => x.bet.id === betId);
    return p ? <ProposedBetView state={state} p={p} prompt={prompt} /> : <section className="pane"><p className="muted">Bet {betId} is not in the current state.</p></section>;
  }
  const { bet } = v;
  const phase = bet.phase;
  const execRow = (d: BetViewModel['deliverables'][number]) => phase === 'execute' || (phase === 'explore' && d.deliverable.status !== 'exploring');

  return (
    <section className="pane betview" aria-labelledby="bet-h">
      <div className="pane-head">
        <h2 id="bet-h">{bet.title} <small className="muted">{bet.id}</small></h2>
        <span><Badge tone={bet.kind}>{bet.kind}</Badge> <Badge tone={`phase-${phase}`}>{phase}</Badge> <span className="muted small">plan v{bet.planVersion}</span></span>
      </div>

      <div className="actions">
        {phase === 'explore' && <CopyPrompt label="Copy exploration prompt" text={prompt({ role: 'bet-manager', purpose: 'explore', betId })} />}
        {phase === 'execute' && <CopyPrompt label="Copy refine-plan prompt" text={prompt({ role: 'bet-manager', purpose: 'refine-plan', betId })} />}
        {phase !== 'closed' && <CopyPrompt label="Copy review prompt" text={prompt({ role: 'reviewer', purpose: 'review', betId })} />}
        {phase === 'review' && <CopyPrompt label="Copy manager reconcile prompt" text={prompt({ role: 'tree-manager', purpose: 'reconcile', betId })} />}
        {phase === 'closed' && <CopyPrompt label="Copy next-bet prompt" text={prompt({ role: 'bet-manager', purpose: 'next-bet', betId })} />}
      </div>

      <table className="kv">
        <tbody>
          <BetHeaderRows bet={bet} claim={v.claim} deliverables={v.deliverables.map((d) => d.deliverable)} target={v.target.title ?? v.target.id} scope={v.scope.filter((s) => s.id !== bet.targetNodeId).map((s) => s.title ?? s.id)} />
          {v.parentBet && <tr><th scope="row">Supports</th><td>{v.parentBet.deliverableId} of <button type="button" className="link" onClick={() => selectBet(v.parentBet!.id)}>{v.parentBet.title}</button></td></tr>}
          {v.supportBets.length > 0 && <tr><th scope="row">Supported by</th><td>{v.supportBets.map((s, i) => <span key={s.id}>{i > 0 && ', '}<button type="button" className="link" onClick={() => selectBet(s.id)}>{s.title}</button> <span className="muted">({s.phase}, for {s.deliverableId})</span></span>)}</td></tr>}
          <tr><th scope="row">Due</th><td>{bet.dueAt ? new Date(bet.dueAt).toLocaleString() : '—'}</td></tr>
          <tr><th scope="row">Next action</th><td>{bet.nextAction || '—'}</td></tr>
        </tbody>
      </table>

      <h3>Protocol</h3>
      <table className="kv">
        <tbody>
          <tr><th scope="row">Task</th><td>{bet.protocol.task}</td></tr>
          <tr><th scope="row">Baseline</th><td>{bet.protocol.baseline}</td></tr>
          <tr><th scope="row">Success criterion</th><td>{bet.protocol.successCriterion}</td></tr>
          <tr><th scope="row">Questions</th><td>{bet.protocol.questions.length ? <ul className="plain">{bet.protocol.questions.map((q) => <li key={q.id}><code>{q.id}</code> {q.text}</li>)}</ul> : <span className="muted">none</span>}</td></tr>
          <tr><th scope="row">Metrics</th><td>{bet.protocol.metrics.length ? <ul className="plain">{bet.protocol.metrics.map((m) => <li key={m.id}><code>{m.id}</code> {m.name} ({m.unit}) — {m.method} <span className="muted">Criterion: {m.criterion}</span></li>)}</ul> : <span className="muted">none</span>}</td></tr>
        </tbody>
      </table>

      <BetTracker state={state} betId={betId} cells={(id) => {
        const d = v.deliverables.find((x) => x.deliverable.id === id);
        if (!d) return {};
        return {
          evidence: (d.selectedArtifacts.length || d.readyEvidence.length) ? (<>
            {d.selectedArtifacts.length > 0 && <div>Adopted: {d.selectedArtifacts.map((a) => a.label ?? a.id).join(', ')}</div>}
            {d.readyEvidence.length > 0 && <ul className="plain">{d.readyEvidence.map((e) => <li key={e.id}><code>{e.id}</code> {e.missing ? <span className="err">missing</span> : e.snippet}</li>)}</ul>}
            {d.supportBets.length > 0 && <div className="muted">supported by {d.supportBets.map((s) => s.title).join(', ')}</div>}
          </>) : undefined,
          actions: execRow(d) ? (
            <div className="stack">
              <CopyPrompt label="Copy execution prompt" text={prompt({ role: 'execution', purpose: 'execute', betId, deliverableId: id })} />
              {phase === 'execute' && <CopyPrompt label="Copy sync prompt" text={prompt({ role: 'execution', purpose: 'sync', betId, deliverableId: id })} />}
            </div>
          ) : <span className="muted small">{phase === 'closed' ? 'closed' : 'execution starts once its Linear project and tickets exist'}</span>,
        };
      }} />

      {v.artifacts.length > 0 && (<>
        <h3>Artifacts and reviews</h3>
        <ol className="timeline">
          {v.artifacts.map((a) => (
            <li key={a.entry.id} className={a.supersededById ? 'superseded' : ''}>
              <strong>{a.label}</strong> <code className="muted">{a.entry.id}</code> {a.supersededById && <Badge>superseded by {a.supersededById}</Badge>}{a.selectedBy.length > 0 && <Badge tone="ok">adopted by {a.selectedBy.join(', ')}</Badge>}
              <div className="small">{a.approach} {a.refs.map((r, i) => <span key={i}> · <Ref r={r} /></span>)}</div>
              {a.reviews.map((r) => <div key={r.id} className="small review-line">Review {r.id}: <strong>{r.data.decision}</strong> — {r.data.observations}{r.data.nextChange && <> Next: {r.data.nextChange}</>}</div>)}
            </li>
          ))}
        </ol>
      </>)}

      <h3>Runs and observations</h3>
      {v.runs.length === 0 ? <p className="muted">No frozen runs yet. A completed ticket is not a result.</p> : v.runs.map((r) => (
        <details key={r.entry.id} open className="run">
          <summary><strong>{r.entry.data.participant}</strong> — {r.entry.data.mode} run on plan v{r.entry.data.snapshot.planVersion}, {new Date(r.entry.data.occurredAt).toLocaleString()} <code className="muted">{r.entry.id}</code>{r.entry.data.retrospective && <Badge>retrospective</Badge>}</summary>
          <p className="small">{r.entry.data.context}</p>
          {Object.entries(r.byKind).map(([kind, list]) => (
            <div key={kind} className="obs-group">
              <h4>{kind.replace('_', ' ')}</h4>
              <ul className="plain">{list!.map((o) => (
                <li key={o.entry.id} className={o.supersededById ? 'superseded' : ''}>
                  {observationText(o.value)} <span className="muted small">[{o.entry.data.provenance}] {o.entry.id}{o.supersedesId && ` corrects ${o.supersedesId}`}</span>
                  {o.supersededById && <span className="small"> (superseded by {o.supersededById})</span>}
                  {o.entry.data.sourceExcerpt && <div className="small muted">“{o.entry.data.sourceExcerpt}”</div>}
                </li>
              ))}</ul>
            </div>
          ))}
        </details>
      ))}

      <ReviewHandoff state={state} betId={betId} prompt={prompt} />

      <TreeDiffSection state={state} betId={betId} />

      {(v.pending.length > 0 || v.followups.length > 0 || v.blockers.length > 0) && (<>
        <h3>Pending and blockers</h3>
        <ul className="plain">
          {v.pending.map((r) => <li key={r.id} className="warn">pending <code>{r.id}</code>: {entrySnippet(r)}</li>)}
          {v.blockers.map((b, i) => <li key={`b${i}`} className="err">{b}</li>)}
        </ul>
      </>)}
    </section>
  );
}

// ---------------------------------------------------------------- review and handoff (read-only)

/** SPEC §6.4, §7.1 Review/Closed: the stored review and its copy-ready next-bet prompt, or the proposal still pending. */
export function ReviewHandoff({ state, betId, prompt }: { state: State; betId: string; prompt: PromptFn }) {
  const v = selectBetView(state, betId);
  if (!v) return null;
  // A review report the tree manager has not reconciled yet: shown in full (verdict, recommended tree changes,
  // handoff) so the user can read it, but with no copy button: the handoff is ready only once the manager stores it.
  const pendingReview = [...v.pending].reverse().find((r) => r.data.payload.kind === 'review');
  const proposal = pendingReview && pendingReview.data.payload.kind === 'review' ? pendingReview.data.payload.recommendation : null;
  return (
    <>
      <h3>Review and handoff</h3>
      <p className="small">Results sheet: {v.bet.resultsSheetUrl
        ? <a href={v.bet.resultsSheetUrl} target="_blank" rel="noopener noreferrer">{v.bet.resultsSheetUrl}</a>
        : <span className="muted">none linked yet</span>}</p>
      {proposal && pendingReview && (
        <div className="proposed-review">
          <p className="warn">Proposed by the reviewer, not yet reconciled by the tree manager (<code>{pendingReview.id}</code>).</p>
          <table className="kv">
            <tbody>
              <tr><th scope="row">Verdict</th><td><Badge tone={`verdict-${proposal.verdict}`}>{proposal.verdict}</Badge></td></tr>
              <tr><th scope="row">Summary</th><td>{proposal.summary}</td></tr>
              <tr><th scope="row">Limitations</th><td>{proposal.limitations}</td></tr>
              <tr><th scope="row">Evidence</th><td>{proposal.evidenceIds.length ? proposal.evidenceIds.map((id, i) => <span key={id}>{i > 0 && ', '}<code>{id}</code></span>) : <span className="muted">none cited</span>}</td></tr>
              <tr><th scope="row">Next-bet context</th><td><pre className="handoff">{proposal.nextBetContext}</pre></td></tr>
            </tbody>
          </table>
          {v.bet.phase !== 'review' && <CopyPrompt label="Copy manager reconcile prompt" text={prompt({ role: 'tree-manager', purpose: 'reconcile', betId })} />}
        </div>
      )}
      {v.review ? (
        <table className="kv">
          <tbody>
            <tr><th scope="row">Verdict</th><td><Badge tone={`verdict-${v.review.verdict}`}>{v.review.verdict}</Badge></td></tr>
            <tr><th scope="row">Summary</th><td>{v.review.summary}</td></tr>
            <tr><th scope="row">Limitations</th><td>{v.review.limitations}</td></tr>
            <tr><th scope="row">Evidence</th><td>{v.reviewEvidence.length ? <ul className="plain">{v.reviewEvidence.map((e) => <li key={e.id}><code>{e.id}</code> {e.missing ? <span className="err">missing</span> : e.snippet}</li>)}</ul> : <span className="muted">none cited</span>}</td></tr>
            <tr><th scope="row">Next-bet context</th><td><pre className="handoff">{v.review.nextBetContext}</pre><CopyPrompt label="Copy next-bet prompt" text={prompt({ role: 'bet-manager', purpose: 'next-bet', betId })} /></td></tr>
          </tbody>
        </table>
      ) : proposal ? null : v.proposedReview ? (
        <p>Latest review recommendation (reconciled, not stored as this bet's review): {entrySnippet(v.proposedReview)}</p>
      ) : <p className="muted">No review yet.</p>}
    </>
  );
}

// ---------------------------------------------------------------- tree diff (read-only)

/** SPEC §7 "Latest tree diff", §7.1 Closed "tree diff": material changes by stable ID with reason, fields and sources, plus results. */
export function TreeDiffSection({ state, betId }: { state: State; betId: string }) {
  const d = selectBetDiff(state, betId);
  if (!d) return null;
  const own = new Set(d.fromThisBet);
  const count = d.groups.reduce((n, g) => n + g.changes.length, 0);
  const window = `entries ${d.fromSeq + 1}–${d.toSeq ?? 'now'}`;
  const bet = state.bets.find((b) => b.id === betId);
  return (
    <>
      <h3>{d.closed ? 'Tree diff during this bet' : 'Latest tree diff'}</h3>
      {count === 0 && d.results.length === 0 ? (
        <p className="muted">No material tree changes or results under {d.rootId} since this bet started ({window}).</p>
      ) : (
        <details className="diff" open={d.closed || bet?.phase === 'review'}>
          <summary>
            {count} change{count === 1 ? '' : 's'} to {d.groups.length} item{d.groups.length === 1 ? '' : 's'}{d.results.length > 0 && `, ${d.results.length} result entr${d.results.length === 1 ? 'y' : 'ies'}`}
            <span className="muted small"> under {d.rootId}, {window}; {own.size} from this bet</span>
          </summary>
          <ul className="plain diff-groups">
            {d.groups.map((g) => (
              <li key={`${g.entity}:${g.entityId}`} className="diff-group">
                <div><Badge>{g.entity}</Badge> <strong>{g.title ?? g.entityId}</strong> <code className="muted">{g.entityId}</code></div>
                <ul className="plain">
                  {g.changes.map((c) => (
                    <li key={c.entryId} className={`diff-change ${own.has(c.entryId) ? 'own' : ''}`}>
                      <div className="small">
                        {c.created ? <Badge tone="ok">created</Badge> : null} {c.reason}{' '}
                        <span className="muted">· <code>{c.entryId}</code> #{c.seq} {new Date(c.at).toLocaleString()}{own.has(c.entryId) && ' · this bet'}</span>
                      </div>
                      {c.fields.length > 0 && (
                        <table className="diff-fields">
                          <tbody>
                            {c.fields.map((f) => (
                              <tr key={f.field}>
                                <th scope="row">{f.field}</th>
                                <td>{c.created ? <span className="diff-after">{diffValueText(f.after)}</span> : <><span className="diff-before">{diffValueText(f.before)}</span> → <span className="diff-after">{diffValueText(f.after)}</span></>}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                      {c.sourceIds.length > 0 && <div className="small muted">sources: {c.sourceIds.map((id, i) => <span key={id}>{i > 0 && ', '}<code>{id}</code></span>)}</div>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {d.results.length > 0 && (<>
            <h4>Results recorded</h4>
            <ul className="plain small">{d.results.map((e) => <li key={e.id}><code>{e.id}</code> {entrySnippet(e)}</li>)}</ul>
          </>)}
        </details>
      )}
    </>
  );
}
