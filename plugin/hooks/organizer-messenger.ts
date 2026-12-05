// organizer-messenger: the Organizer v3 messenger mod (SPEC.md §5, docs/CONTRACTS.md "Messenger mod ↔ CLI").
// It binds a session to a role, records verified Linear ticket transitions and creates as reports
// through the local CLI, asks for a factual work report on a meaningful change, and wakes the tree
// manager after persisted reports (docs/CONTRACTS.md "Messenger mod ↔ CLI" says exactly when). No Node
// imports: everything outside goes through `$`.
import type { EngineInterface, Register } from 'claude-code'
import {
  GET_ISSUE_FIELDS, LINEAR_SERVER, LINEAR_TOOL_RE, LIST_ISSUES_FIELDS, LIST_ISSUES_MAX_PAGES, classifyChange, classifyLinearCall,
  crossCheck, dedupeKey, deriveTransition, isFreshTransition, isMeaningful, parseCreateResult, parseIssueList, parseIssueResult,
  resultJson, saveResultUpdatedAt, transitionKey, type ListedIssue, type ParsedIssue,
} from './linear'
import {
  ATTACH_USAGE, TEXT, defaultOrgBin, discoveredKey, discoveredReport, isOrgSubmitCommand, parseAttachArgs, parseJson, trackedLinks,
  parseSubmitError, parseSubmitOutput, pendingWakeText, rejectedSpoolItems, reportEntries, reportKindInCommand, resolvePath, wakeText,
  type Attached, type Binding, type SubmitError,
} from './messenger-core'

type $T = EngineInterface
type Ctx = { sid: string; a: Attached }
type Report = { kind: string } & Record<string, unknown>

const KEY = {
  binding: (sid: string) => `org-binding:${sid}`,
  awaiting: (sid: string) => `org-awaiting:${sid}`,
  sent: (sid: string) => `org-sent:${sid}`,
}

async function context($: $T): Promise<Ctx | null> {
  const sid = await $.session.id()
  const a = (await $.store.get(KEY.binding(sid))) as Attached | undefined
  return a && typeof a.workspace === 'string' && a.binding ? { sid, a } : null
}

type OrgRun = { ok: true; json: unknown; stdout: string } | { ok: false; error: string; parsed?: SubmitError }

/** Runs the CLI: `<org> <args> --workspace <ws> [--session <sid>]`. */
async function runOrg($: $T, org: string, workspace: string, args: string[], opts: { sid?: string; stdin?: string } = {}): Promise<OrgRun> {
  const argv = [org, ...args, '--workspace', workspace, ...(opts.sid ? ['--session', opts.sid] : [])]
  try {
    const r = await $.process.run(argv, { cwd: workspace, stdin: opts.stdin, timeoutMs: 30_000 })
    if (r.exitCode !== 0) {
      const parsed = parseSubmitError(r.stderr.trim()) ?? undefined
      return { ok: false, error: parsed?.message ?? (r.stderr.trim() || `exit ${r.exitCode}`), ...(parsed ? { parsed } : {}) }
    }
    return { ok: true, json: parseJson(r.stdout.trim()), stdout: r.stdout }
  } catch (err) {
    return { ok: false, error: String(err) }
  }
}

/** Wakes the tree manager with the CONTRACTS.md text. Returns notes for the model (empty when woken). */
async function wake($: $T, c: Ctx, entryId: string, kind: string): Promise<string[]> {
  return send($, c, wakeText(entryId, c.a.binding, kind))
}

/**
 * One wake for whatever is pending, from `org pending` (the contract text for one report, a count for
 * several); nothing when nothing is pending. `org pending` is workspace-wide, so it takes no --session.
 */
async function wakePending($: $T, c: Ctx): Promise<string[]> {
  const pending = await runOrg($, c.a.org, c.a.workspace, ['pending'])
  if (!pending.ok) return [TEXT.wakeRefused(`could not list pending reports: ${pending.error}`)]
  const text = pendingWakeText(reportEntries(pending.json))
  return text ? send($, c, text) : []
}

async function send($: $T, c: Ctx, text: string): Promise<string[]> {
  const found = await runOrg($, c.a.org, c.a.workspace, ['binding', '--role', 'tree-manager'])
  if (!found.ok) return [TEXT.wakeRefused(found.error)]
  const manager = found.json as Binding | null
  if (!manager || typeof manager.sessionId !== 'string') return [TEXT.noManager]
  if (manager.sessionId === c.sid) return []
  try {
    const sent = await $.session.send({ to: { sessionId: manager.sessionId }, text })
    return sent.isDelivered ? [] : [TEXT.wakeRefused(sent.reason)]
  } catch (err) {
    return [TEXT.wakeRefused(String(err))]
  }
}

/**
 * What a submit did: a new entry, spooled (no entry yet; the CLI could not dedupe it), an entry the
 * workspace already held (replayed or deduped), or nothing.
 */
type Outcome = 'new' | 'spooled' | 'existing' | 'failed'

/**
 * `org submit -` with the report on stdin, then at most one wake, and only when `notify`:
 * - the CLI replayed spooled reports first (`spoolReplayed` > 0, also when the live report then failed or
 *   was spooled): one wake from `org pending`, which covers those and the live report;
 * - otherwise the contract wake for a new entry; none for a replayed, deduped or spooled one.
 */
async function submit($: $T, c: Ctx, report: Report, dedupe?: string, notify = true): Promise<{ notes: string[]; outcome: Outcome }> {
  const args = ['submit', '-', ...(dedupe ? ['--dedupe', dedupe] : [])]
  const what = `the ${report.kind} report`
  const r = await runOrg($, c.a.org, c.a.workspace, args, { sid: c.sid, stdin: JSON.stringify(report) })
  if (!r.ok) {
    const notes = [TEXT.submitFailed(what, r.error, r.parsed?.spool)]
    // No readable error at all: the replay may have persisted something, so ask the workspace.
    if (notify && (!r.parsed || (r.parsed.spool?.replayed ?? 0) > 0)) notes.push(...(await wakePending($, c)))
    return { notes, outcome: 'failed' }
  }
  const out = parseSubmitOutput(r.stdout)
  if (!out) return { notes: [TEXT.submitFailed(what, 'unreadable CLI output')], outcome: 'failed' }
  const replayedSpool = (out.spool?.replayed ?? 0) > 0
  const notes: string[] = []
  if (out.spooled) notes.push(TEXT.spooled(out))
  else if (rejectedSpoolItems(out.spool).length && out.spool) notes.push(TEXT.spoolRejected(out.spool))
  const outcome: Outcome = out.spooled ? 'spooled' : !out.entryId || out.replayed || out.deduped ? 'existing' : 'new'
  if (notify && replayedSpool) notes.push(...(await wakePending($, c)))
  else if (notify && outcome === 'new' && out.entryId) notes.push(...(await wake($, c, out.entryId, report.kind)))
  return { notes, outcome }
}

/**
 * Tickets the session was asked to read, and why: after its own save (with that save's `updatedAt`, so the
 * read gets the same no-op check as the mod's own read) or for a sync.
 */
type Awaited = { why: 'save'; savedAt: string | null } | { why: 'sync' }
type Awaiting = Record<string, Awaited>
async function getAwaiting($: $T, sid: string): Promise<Awaiting> {
  const v = await $.store.get(KEY.awaiting(sid))
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {}
  const out: Awaiting = {}
  for (const [id, a] of Object.entries(v as Record<string, unknown>)) {
    // Older values were the bare reason; a bare 'save' has no timestamp, so its check passes as before.
    const why = typeof a === 'string' ? a : typeof a === 'object' && a !== null ? (a as { why?: unknown }).why : undefined
    const savedAt = typeof a === 'object' && a !== null ? (a as { savedAt?: unknown }).savedAt : undefined
    if (why === 'save') out[id] = { why, savedAt: typeof savedAt === 'string' ? savedAt : null }
    else if (why === 'sync') out[id] = { why }
  }
  return out
}
async function addAwaiting($: $T, sid: string, ids: string[], a: Awaited): Promise<void> {
  const cur = await getAwaiting($, sid)
  for (const id of ids) cur[id] = a
  await $.store.set(KEY.awaiting(sid), cur)
}

/** dedupeKeys of the reports already in the workspace (from `org read`). */
function knownKeys(state: unknown): Set<string> {
  const entries = typeof state === 'object' && state !== null ? (state as { entries?: unknown }).entries : undefined
  const keys = new Set<string>()
  if (Array.isArray(entries)) for (const en of entries) {
    const k = (en as { data?: { dedupeKey?: unknown } } | null)?.data?.dedupeKey
    if (typeof k === 'string') keys.add(k)
  }
  return keys
}

type RecordOpts = {
  /**
   * Set when the read follows the session's own save: that save's `updatedAt` (null when its result had
   * none). A transition not entered within the window of it is a no-op save and is not recorded. This is
   * also what makes the change the session's own, so a work report may be due.
   */
  save?: { updatedAt: string | null }
  /** dedupeKeys already in the workspace: such a transition is not submitted again. */
  known?: Set<string>
  /** Wake the manager for a new entry (false in /org-sync, which sends one wake at the end). */
  wake?: boolean
}

/** Persists the verified transition of an authoritative read, at most once per transition per session. */
async function record($: $T, c: Ctx, issue: ParsedIssue, opts: RecordOpts): Promise<string[]> {
  const t = deriveTransition(issue)
  if (!t) return []
  if (t.before !== null && t.before.stateId === t.after.stateId) return []
  if (opts.save && !isFreshTransition(t, opts.save.updatedAt)) return []
  const sent = ((await $.store.get(KEY.sent(c.sid))) as Record<string, string> | undefined) ?? {}
  const tk = transitionKey(t)
  if (sent[issue.ticketId] === tk) return []
  const key = dedupeKey(t.before, t.after)
  if (opts.known?.has(key)) {
    await $.store.set(KEY.sent(c.sid), { ...sent, [issue.ticketId]: tk })
    return []
  }
  const { notes, outcome } = await submit($, c, { kind: 'ticket_state', before: t.before, after: t.after }, key, opts.wake ?? true)
  if (outcome !== 'failed') await $.store.set(KEY.sent(c.sid), { ...sent, [issue.ticketId]: tk })
  // Only a transition this session's own save just made, and that the workspace did not already hold.
  const ownNew = outcome === 'new' || outcome === 'spooled'
  if (ownNew && opts.save && c.a.binding.role === 'execution' && isMeaningful(t.before, t.after)) {
    notes.push(TEXT.workReport(issue.ticketId, `${t.before?.name ?? 'new'} → ${t.after.name}, ${classifyChange(t.before, t.after)}`, c.a.org, c.a.workspace, c.sid))
  }
  return notes
}

/** The mod's own authoritative read. Null when $.mcp.call is refused, throws or errors. */
async function readIssue($: $T, id: string): Promise<ParsedIssue | null> {
  try {
    const r = await $.mcp.call(LINEAR_SERVER, 'get_issue', { id, fields: [...GET_ISSUE_FIELDS] })
    return r.isError ? null : parseIssueResult(r)
  } catch {
    return null
  }
}

/** Every ticket of a Linear project, by list_issues {project} (all pages up to the cap). Null when a page cannot be read. */
async function listProjectIssues($: $T, project: string): Promise<ListedIssue[] | null> {
  const out: ListedIssue[] = []
  let cursor: string | null = null
  for (let page = 0; page < LIST_ISSUES_MAX_PAGES; page++) {
    try {
      const r = await $.mcp.call(LINEAR_SERVER, 'list_issues', { project, fields: [...LIST_ISSUES_FIELDS], ...(cursor ? { cursor } : {}) })
      const list = r.isError ? null : parseIssueList(r)
      if (!list) return null
      out.push(...list.issues)
      if (!list.hasNextPage || !list.cursor) break
      cursor = list.cursor
    } catch {
      return null
    }
  }
  return out
}

const withNotes = <R extends { context?: readonly string[] }>(ran: R, notes: string[]): R =>
  notes.length ? { ...ran, context: [...(ran.context ?? []), ...notes] } : ran

export const register: Register = on => {
  // §5.2: Linear MCP calls in attached sessions. next(e) runs exactly once; its result is always returned.
  on('tool.call', { tool: LINEAR_TOOL_RE }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined || ran.isError) return ran
    try {
      const c = await context($)
      if (!c || c.a.binding.role === 'tree-manager') return ran
      const args = e as unknown as Record<string, unknown>
      const call = classifyLinearCall(String(e.tool), args)
      const output: unknown = ran.text ?? ran.result
      const notes: string[] = []
      if (call.kind === 'create' || call.kind === 'create-project' || call.kind === 'create-initiative') {
        // Ids and URLs of what the session made, so the tree manager can link them (the bet manager's plan_patch
        // carries the links; these context reports are the record that the entity exists).
        const made = parseCreateResult(output)
        if (made) {
          const what = call.kind === 'create' ? 'ticket' : call.kind === 'create-project' ? 'project' : 'initiative'
          const where = call.kind === 'create' && call.project ? ` in project ${call.project}`
            : call.kind === 'create-project' && call.initiatives.length ? ` in initiative ${call.initiatives.join(', ')}` : ''
          const text = `Created Linear ${what} ${made.identifier}${made.title ? `: ${made.title}` : ''}${where}.`
          notes.push(...(await submit($, c, { kind: 'context', text, refs: [{ label: made.identifier, uri: made.url }] })).notes)
        }
      } else if (call.kind === 'transition') {
        const issue = await readIssue($, call.ticketId)
        const t = deriveTransition(issue)
        const saved = resultJson(output)
        if (!issue || !t || (saved !== null && !crossCheck(output, t.after))) {
          await addAwaiting($, c.sid, [call.ticketId, ...(issue ? [issue.ticketId] : [])], { why: 'save', savedAt: saveResultUpdatedAt(output) })
          notes.push(TEXT.readFallback(call.ticketId))
        } else {
          notes.push(...(await record($, c, issue, { save: { updatedAt: saveResultUpdatedAt(output) } })))
        }
      } else if (call.kind === 'read') {
        // Fallback (a) / sync: record from a get_issue result the session itself made, only when asked for.
        const awaiting = await getAwaiting($, c.sid)
        const issue = parseIssueResult(output)
        const ids = issue ? [call.ticketId, issue.ticketId, issue.uuid ?? ''].filter(id => id in awaiting) : []
        if (issue && issue.history.length > 0 && ids.length > 0) {
          // After the session's own save: the same no-op check as the mod's own read, against that save's updatedAt.
          const saved = ids.map(id => awaiting[id]).find(a => a?.why === 'save')
          const save = saved?.why === 'save' ? { updatedAt: saved.savedAt } : undefined
          let known: Set<string> | undefined
          if (!save) {
            const state = await runOrg($, c.a.org, c.a.workspace, ['read'])
            known = state.ok ? knownKeys(state.json) : undefined
          }
          notes.push(...(await record($, c, issue, { save, known })))
          for (const id of ids) delete awaiting[id]
          await $.store.set(KEY.awaiting(c.sid), awaiting)
        }
      }
      return withNotes(ran, notes)
    } catch (err) {
      $.ui.log(`organizer-messenger: ${String(err)}`, { to: 'debug' })
      return ran
    }
  }).catch(($, e, next) => next(e))

  // §5.2 step 5: an `org submit` the agent ran through Bash → wake the tree manager (CONTRACTS.md says when).
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined || !isOrgSubmitCommand(e.command)) return ran
    try {
      // A failed submit inside a pipeline or before `; echo` exits 0: its error JSON is then in a non-error result.
      const failed = ran.isError || (!parseSubmitOutput(ran.text ?? '') && parseSubmitError(ran.text ?? '') !== null)
      if (failed) {
        // A failed submit may still have persisted the spooled reports it replayed first. The Bash error
        // result has no typed stderr, but its text holds what the command printed (the CLI's error JSON).
        const c = await context($)
        if (!c) return ran
        const text = ran.text ?? (typeof ran.result === 'string' ? ran.result : '')
        const err = parseSubmitError(text)
        if (!err) return withNotes(ran, await wakePending($, c)) // no readable error: ask the workspace
        if (!err.spool || (err.spool.replayed === 0 && rejectedSpoolItems(err.spool).length === 0)) return ran
        const notes = [TEXT.bashSubmitFailed(err.spool)]
        if (err.spool.replayed > 0) notes.push(...(await wakePending($, c)))
        return withNotes(ran, notes)
      }
      const out = parseSubmitOutput(ran.text ?? '')
      if (!out) return ran
      const c = await context($)
      if (!c) return ran
      // Spooled reports replayed before this one: one wake from `org pending` covers them and this one.
      if (out.spooled) return withNotes(ran, [TEXT.spooled(out), ...((out.spool?.replayed ?? 0) > 0 ? await wakePending($, c) : [])])
      const rejected = out.spool && rejectedSpoolItems(out.spool).length ? [TEXT.spoolRejected(out.spool)] : []
      if ((out.spool?.replayed ?? 0) > 0) return withNotes(ran, [...rejected, ...(await wakePending($, c))])
      if (!out.entryId || out.replayed || out.deduped) return withNotes(ran, rejected)
      // `org submit <file>` does not show the kind, and its output does not carry it: read the entry itself
      // for its kind and scope. The command text and the binding are the fallback when the read fails.
      const state = await runOrg($, c.a.org, c.a.workspace, ['read'])
      const entry = state.ok ? reportEntries(state.json).find(r => r.entryId === out.entryId) : undefined
      const text = entry ? wakeText(out.entryId, entry, entry.kind) : wakeText(out.entryId, c.a.binding, reportKindInCommand(e.command))
      return withNotes(ran, [...rejected, ...(await send($, c, text))])
    } catch (err) {
      $.ui.log(`organizer-messenger: ${String(err)}`, { to: 'debug' })
      return ran
    }
  }).catch(($, e, next) => next(e))

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'org-attach', description: 'Bind this session to an Organizer role', argumentHint: '<role> [bet-id] [deliverable-id] [--workspace dir]' })
    await $.command.register({ name: 'org-report', description: 'Ask this session for a short factual Organizer report' })
    await $.command.register({ name: 'org-sync', description: 'Replay the Organizer spool and verify linked Linear tickets' })
    return started
  })

  on('command.run', { command: 'org-attach' }, async ($, e) => {
    const p = parseAttachArgs(e.args)
    if (!p.ok) return { text: p.error }
    const sid = await $.session.id()
    const cwd = await $.session.cwd()
    const workspace = resolvePath(cwd, p.workspace ?? '.')
    const org = p.org ? resolvePath(cwd, p.org) : defaultOrgBin($.plugin.root)
    const args = ['attach', p.role, ...(p.betId ? [p.betId] : []), ...(p.deliverableId ? [p.deliverableId] : []), ...(p.force ? ['--force'] : [])]
    const r = await runOrg($, org, workspace, args, { sid })
    if (!r.ok) {
      const hint = p.role === 'tree-manager' && !p.force ? ' If another tree manager is attached and you mean to replace it, run /org-attach tree-manager --force.' : ''
      return { text: `Organizer attach failed: ${r.error}.${hint}` }
    }
    const out = r.json as { binding?: Binding & { workspace?: string } } | undefined
    const binding: Binding = { sessionId: sid, role: p.role, ...(p.betId ? { betId: p.betId } : {}), ...(p.deliverableId ? { deliverableId: p.deliverableId } : {}) }
    const ws = typeof out?.binding?.workspace === 'string' ? out.binding.workspace : workspace
    await $.store.set(KEY.binding(sid), { workspace: ws, org, binding } satisfies Attached)
    const scope = [p.betId && `bet ${p.betId}`, p.deliverableId && `deliverable ${p.deliverableId}`].filter(Boolean).join(', ')
    return { text: `Organizer: session ${sid} attached as ${p.role}${scope ? ` (${scope})` : ''}, workspace ${ws}.` }
  })

  on('command.run', { command: 'org-report' }, async $ => {
    const c = await context($)
    if (!c) return { text: `Organizer: attach first. ${ATTACH_USAGE}` }
    const text = c.a.binding.role === 'tree-manager' ? TEXT.managerSync(c.a.org, c.a.workspace) : TEXT.report(c.a.binding.role, c.a.org, c.a.workspace, c.sid)
    return { text: 'Organizer: asked this session for a report.', context: [text] }
  })

  on('command.run', { command: 'org-sync' }, async $ => {
    const c = await context($)
    if (!c) return { text: `Organizer: attach first. ${ATTACH_USAGE}` }
    const lines: string[] = []
    const sync = await runOrg($, c.a.org, c.a.workspace, ['sync'])
    const notes: string[] = []
    if (sync.ok) {
      // The replay count includes requests the server had already applied, so it never decides the wake.
      const s = sync.json as { replayed?: number; remaining?: number; errors?: { rejected?: unknown }[] } | undefined
      const rejected = Array.isArray(s?.errors) ? s.errors.filter(x => typeof x?.rejected === 'string').length : 0
      lines.push(`spool: ${s?.replayed ?? 0} replayed, ${s?.remaining ?? 0} remaining${rejected ? `, ${rejected} rejected (moved to pending/rejected/)` : ''}`)
    } else lines.push(`spool replay failed: ${sync.error}`)

    if (c.a.binding.role === 'tree-manager') {
      return { text: `Organizer sync: ${lines.join('; ')}; asked this session to reconcile pending reports.`, context: [...notes, TEXT.managerSync(c.a.org, c.a.workspace)] }
    }

    const state = await runOrg($, c.a.org, c.a.workspace, ['read'])
    const tracked = state.ok ? trackedLinks(state.json, c.a.binding) : { tickets: [], projects: [] }
    if (!state.ok) lines.push(`could not read state: ${state.error}`)
    const known = state.ok ? knownKeys(state.json) : undefined
    // Discovery: list each tracked project's issues, so tickets made there (by anyone) are found and named for linking.
    const tickets = [...tracked.tickets]
    const unlisted: string[] = []
    let discovered = 0
    for (const p of tracked.projects) {
      const listed = await listProjectIssues($, p.id)
      if (!listed) {
        unlisted.push(p.id)
        continue
      }
      for (const t of listed) {
        if (tickets.includes(t.ticketId)) continue
        tickets.push(t.ticketId)
        discovered += 1
        const key = discoveredKey(p.id, t.ticketId)
        if (known?.has(key)) continue
        notes.push(...(await submit($, c, discoveredReport(p, t), key, false)).notes)
      }
    }
    if (tracked.projects.length) lines.push(`${tracked.projects.length} Linear project(s) listed${discovered ? `, ${discovered} unlinked ticket(s) found` : ''}${unlisted.length ? `, ${unlisted.length} unreadable` : ''}`)
    if (unlisted.length) notes.push(TEXT.listFailed(unlisted))
    const unread: string[] = []
    for (const id of tickets) {
      const issue = await readIssue($, id)
      if (!issue || !deriveTransition(issue)) {
        unread.push(id)
        continue
      }
      notes.push(...(await record($, c, issue, { known, wake: false })))
    }
    lines.push(`${tickets.length} linked ticket(s) checked${unread.length ? `, ${unread.length} unreadable` : ''}`)
    if (unread.length) {
      await addAwaiting($, c.sid, unread, { why: 'sync' })
      notes.push(TEXT.syncRead(unread))
    }

    // SPEC §5.1: one manager wake for whatever is pending (replayed, just recorded, or an earlier wake that
    // was refused), from the workspace itself rather than from what this run happened to submit.
    const pending = await runOrg($, c.a.org, c.a.workspace, ['pending'])
    if (pending.ok) {
      const reports = reportEntries(pending.json)
      lines.push(`${reports.length} report(s) pending`)
      const text = pendingWakeText(reports)
      if (text) notes.push(...(await send($, c, text)))
    } else lines.push(`could not list pending reports: ${pending.error}`)
    return { text: `Organizer sync: ${lines.join('; ')}.`, ...(notes.length ? { context: notes } : {}) }
  })
}
