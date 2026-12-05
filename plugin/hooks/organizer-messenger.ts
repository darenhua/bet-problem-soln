// organizer-messenger: the Organizer v3 messenger mod (SPEC.md §5, docs/CONTRACTS.md "Messenger mod ↔ CLI").
// It binds a session to a role, records verified Linear ticket transitions and creates as reports
// through the local CLI, asks for a factual work report on a meaningful change, and wakes the tree
// manager after every persisted report. No Node imports: everything outside goes through `$`.
import type { EngineInterface, Register } from 'claude-code'
import {
  GET_ISSUE_FIELDS, LINEAR_SERVER, LINEAR_TOOL_RE, classifyChange, classifyLinearCall, crossCheck, dedupeKey,
  deriveTransition, isFreshTransition, isMeaningful, parseCreateResult, parseIssueResult, resultJson,
  saveResultUpdatedAt, transitionKey, type ParsedIssue,
} from './linear'
import {
  ATTACH_USAGE, TEXT, defaultOrgBin, isOrgSubmitCommand, linkedTickets, parseAttachArgs, parseJson,
  parseSubmitOutput, reportKindInCommand, resolvePath, wakeText, type Attached, type Binding,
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

type OrgRun = { ok: true; json: unknown; stdout: string } | { ok: false; error: string }

/** Runs the CLI: `<org> <args> --workspace <ws> [--session <sid>]`. */
async function runOrg($: $T, org: string, workspace: string, args: string[], opts: { sid?: string; stdin?: string } = {}): Promise<OrgRun> {
  const argv = [org, ...args, '--workspace', workspace, ...(opts.sid ? ['--session', opts.sid] : [])]
  try {
    const r = await $.process.run(argv, { cwd: workspace, stdin: opts.stdin, timeoutMs: 30_000 })
    if (r.exitCode !== 0) {
      const err = parseJson(r.stderr.trim()) as { error?: { message?: string } | string } | undefined
      const msg = typeof err?.error === 'string' ? err.error : err?.error?.message
      return { ok: false, error: msg ?? (r.stderr.trim() || `exit ${r.exitCode}`) }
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

/** `org submit -` with the report on stdin, then the wake. */
async function submit($: $T, c: Ctx, report: Report, dedupe?: string): Promise<{ notes: string[]; persisted: boolean }> {
  const args = ['submit', '-', ...(dedupe ? ['--dedupe', dedupe] : [])]
  const r = await runOrg($, c.a.org, c.a.workspace, args, { sid: c.sid, stdin: JSON.stringify(report) })
  if (!r.ok) return { notes: [TEXT.submitFailed(`the ${report.kind} report`, r.error)], persisted: false }
  const out = parseSubmitOutput(r.stdout)
  if (!out) return { notes: [TEXT.submitFailed(`the ${report.kind} report`, 'unreadable CLI output')], persisted: false }
  if (out.spooled) return { notes: [TEXT.spooled(out.requestId)], persisted: true }
  if (!out.entryId || out.replayed || out.deduped) return { notes: [], persisted: true }
  return { notes: await wake($, c, out.entryId, report.kind), persisted: true }
}

/** Tickets the session was asked to read, and why: after its own save (a fresh change) or for a sync. */
type Awaiting = Record<string, 'save' | 'sync'>
async function getAwaiting($: $T, sid: string): Promise<Awaiting> {
  const v = await $.store.get(KEY.awaiting(sid))
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Awaiting) : {}
}
async function addAwaiting($: $T, sid: string, ids: string[], why: 'save' | 'sync'): Promise<void> {
  const cur = await getAwaiting($, sid)
  for (const id of ids) cur[id] = why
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
  /** The save_issue result, when the read follows one: rules out a no-op save. */
  saveResult?: unknown
  /** The change was just made in this session (its own save), so a work report is due. */
  fresh: boolean
  /** dedupeKeys already in the workspace: such a transition is not submitted again. */
  known?: Set<string>
}

/** Persists the verified transition of an authoritative read, at most once per transition per session. */
async function record($: $T, c: Ctx, issue: ParsedIssue, opts: RecordOpts): Promise<string[]> {
  const t = deriveTransition(issue)
  if (!t) return []
  if (t.before !== null && t.before.stateId === t.after.stateId) return []
  if (opts.saveResult !== undefined && !isFreshTransition(t, saveResultUpdatedAt(opts.saveResult))) return []
  const sent = ((await $.store.get(KEY.sent(c.sid))) as Record<string, string> | undefined) ?? {}
  const tk = transitionKey(t)
  if (sent[issue.ticketId] === tk) return []
  const key = dedupeKey(t.before, t.after)
  if (opts.known?.has(key)) {
    await $.store.set(KEY.sent(c.sid), { ...sent, [issue.ticketId]: tk })
    return []
  }
  const { notes, persisted } = await submit($, c, { kind: 'ticket_state', before: t.before, after: t.after }, key)
  if (persisted) await $.store.set(KEY.sent(c.sid), { ...sent, [issue.ticketId]: tk })
  if (persisted && opts.fresh && c.a.binding.role === 'execution' && isMeaningful(t.before, t.after)) {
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
      if (call.kind === 'create') {
        const made = parseCreateResult(output)
        if (made) {
          const text = `Created Linear ticket ${made.identifier}${made.title ? `: ${made.title}` : ''}.`
          notes.push(...(await submit($, c, { kind: 'context', text, refs: [{ label: made.identifier, uri: made.url }] })).notes)
        }
      } else if (call.kind === 'transition') {
        const issue = await readIssue($, call.ticketId)
        const t = deriveTransition(issue)
        const saved = resultJson(output)
        if (!issue || !t || (saved !== null && !crossCheck(output, t.after))) {
          await addAwaiting($, c.sid, [call.ticketId, ...(issue ? [issue.ticketId] : [])], 'save')
          notes.push(TEXT.readFallback(call.ticketId))
        } else {
          notes.push(...(await record($, c, issue, { saveResult: output, fresh: true })))
        }
      } else if (call.kind === 'read') {
        // Fallback (a) / sync: record from a get_issue result the session itself made, only when asked for.
        const awaiting = await getAwaiting($, c.sid)
        const issue = parseIssueResult(output)
        const ids = issue ? [call.ticketId, issue.ticketId, issue.uuid ?? ''].filter(id => id in awaiting) : []
        if (issue && issue.history.length > 0 && ids.length > 0) {
          const fresh = ids.some(id => awaiting[id] === 'save')
          let known: Set<string> | undefined
          if (!fresh) {
            const state = await runOrg($, c.a.org, c.a.workspace, ['read'])
            known = state.ok ? knownKeys(state.json) : undefined
          }
          notes.push(...(await record($, c, issue, { fresh, known })))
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

  // §5.2 step 5: an `org submit` the agent ran through Bash → wake the tree manager.
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined || ran.isError || !isOrgSubmitCommand(e.command)) return ran
    try {
      const out = parseSubmitOutput(ran.text ?? '')
      if (!out) return ran
      const c = await context($)
      if (!c) return ran
      if (out.spooled) return withNotes(ran, [TEXT.spooled(out.requestId)])
      if (!out.entryId || out.replayed || out.deduped) return ran
      return withNotes(ran, await wake($, c, out.entryId, reportKindInCommand(e.command)))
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
      const s = sync.json as { replayed?: number; remaining?: number } | undefined
      lines.push(`spool: ${s?.replayed ?? 0} replayed, ${s?.remaining ?? 0} remaining`)
      if ((s?.replayed ?? 0) > 0 && c.a.binding.role !== 'tree-manager') notes.push(...(await send($, c, TEXT.replayWake(s?.replayed ?? 0, c.a.binding))))
    } else lines.push(`spool replay failed: ${sync.error}`)

    if (c.a.binding.role === 'tree-manager') {
      return { text: `Organizer sync: ${lines.join('; ')}; asked this session to reconcile pending reports.`, context: [...notes, TEXT.managerSync(c.a.org, c.a.workspace)] }
    }

    const state = await runOrg($, c.a.org, c.a.workspace, ['read'])
    const tickets = state.ok ? linkedTickets(state.json, c.a.binding) : []
    if (!state.ok) lines.push(`could not read state: ${state.error}`)
    const known = state.ok ? knownKeys(state.json) : undefined
    const unread: string[] = []
    for (const id of tickets) {
      const issue = await readIssue($, id)
      if (!issue || !deriveTransition(issue)) {
        unread.push(id)
        continue
      }
      notes.push(...(await record($, c, issue, { fresh: false, known })))
    }
    lines.push(`${tickets.length} linked ticket(s) checked${unread.length ? `, ${unread.length} unreadable` : ''}`)
    if (unread.length) {
      await addAwaiting($, c.sid, unread, 'sync')
      notes.push(TEXT.syncRead(unread))
    }
    return { text: `Organizer sync: ${lines.join('; ')}.`, ...(notes.length ? { context: notes } : {}) }
  })
}
