import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'
import { DRE6_MCP_TEXT, DRE6_TOOL_TEXT } from './dre6'
import { isOrgSubmitCommand, parseAttachArgs, parseSubmitError, parseSubmitOutput, pendingWakeText, reportEntries, reportKindInCommand, linkedTickets, trackedLinks, wakeText, sh, TEXT } from '../hooks/messenger-core'

const SAVE = 'mcp__claude_ai_Linear__save_issue'
const GET = 'mcp__claude_ai_Linear__get_issue'
const PROG = '907fd894-cc6d-4003-a3a3-5c7bd0c6a670'
const CANC = 'd56d1a31-53ac-4e39-8c2b-635dd5a1f6fa'
// The real save_issue result of moving DRE-6 to Canceled (build transcript, 2026-12-05), trimmed.
const SAVE_CANCEL_TEXT = JSON.stringify({
  id: 'DRE-6', uuid: '99493c7f-2e96-46c5-8505-a6096a91ca15',
  title: '[organizer test] Linear MCP create/read/update check — safe to ignore',
  url: 'https://linear.app/daren-dream/issue/DRE-6/organizer-test-linear-mcp-createreadupdate-check-safe-to-ignore',
  updatedAt: '2026-12-05T11:01:11.177Z', canceledAt: '2026-12-05T11:01:11.133Z', status: 'Canceled', statusType: 'canceled',
})
const SAVE_CREATE_TEXT = JSON.stringify({
  id: 'DRE-7', uuid: 'u-7', title: 'Write the outreach note', url: 'https://linear.app/daren-dream/issue/DRE-7/write-the-outreach-note',
  createdAt: '2026-12-06T10:00:00.000Z', updatedAt: '2026-12-06T10:00:00.000Z', status: 'Todo', statusType: 'unstarted',
})
const BINDING = { sessionId: 'S1', role: 'execution', betId: 'B1', deliverableId: 'D1' }
const RUN = { origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 100 } } as const
/** A report Entry as `org read` / `org pending` print it. */
const reportEntry = (id: string, kind: string, scope: Record<string, string> = { betId: 'B1', deliverableId: 'D1' }) => ({
  id, seq: 1, at: '2026-12-05T12:00:00.000Z', scope, actor: 'S1', data: { kind: 'report', from: BINDING, payload: { kind } },
})
const ok = (stdout: unknown) => ({ value: { exitCode: 0, stdout: JSON.stringify(stdout), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })

type World = {
  attached?: boolean
  role?: string
  mcp?: 'ok' | 'refuse' | 'error' | 'throw'
  submit?: unknown
  /** When set, `org submit` exits 1 with this on stderr. */
  submitErr?: string
  manager?: unknown
  mcpText?: string
  entries?: unknown[]
  /** What `org pending` prints. */
  pending?: unknown[]
  /** Whether $.session.send is delivered (default true). Read at send time, so a test can flip it. */
  delivered?: boolean
  /** What `org read` prints besides entries (default: D1 of B1 linking DRE-6). */
  state?: Record<string, unknown>
  /** The stored binding (default: BINDING with `role`). */
  binding?: Record<string, string>
  /** list_issues result text per project, or per `<project>#<cursor>` for a later page (missing: an error result). */
  lists?: Record<string, string>
  tool: (e: Record<string, unknown>) => unknown
}

function world(on: On, w: World) {
  mock.store(on, w.attached === false ? {} : { 'org-binding:S1': { workspace: '/ws', org: '/repo/bin/org', binding: w.binding ?? { ...BINDING, role: w.role ?? 'execution' } } })
  on('session.id', () => ({ value: 'S1' }))
  const runs: { argv: readonly string[]; stdin?: string }[] = []
  on('process.run', (_, e) => {
    runs.push({ argv: e.argv, stdin: e.init?.stdin })
    if (e.argv[1] === 'submit' && w.submitErr !== undefined) return { value: { exitCode: 1, stdout: '', stderr: w.submitErr, isStdoutTruncated: false, isStderrTruncated: false } }
    if (e.argv[1] === 'submit') return ok(w.submit ?? { entryId: 'E-1', revision: 4, spooled: false, requestId: 'submit-x' })
    if (e.argv[1] === 'read') return ok({ entries: w.entries ?? [], ...(w.state ?? { deliverables: [{ id: 'D1', betId: 'B1', tickets: [{ id: 'DRE-6', url: 'u', title: 't', nodeIds: [] }] }] }) })
    if (e.argv[1] === 'sync') return ok({ replayed: 1, remaining: 0, errors: [] })
    if (e.argv[1] === 'pending') return ok(w.pending ?? [])
    if (e.argv[1] === 'binding') return ok(w.manager === undefined ? { sessionId: 'TM', role: 'tree-manager' } : w.manager)
    return ok({})
  })
  const mcpCalls: { server: string; tool: string; args: Record<string, unknown> }[] = []
  on('mcp.call', (_, e) => {
    mcpCalls.push(e)
    if (w.mcp === 'refuse') return { deny: 'refused by policy' }
    if (w.mcp === 'throw') throw new Error('connector down')
    if (w.mcp === 'error') return { value: { content: [{ type: 'text', text: 'Issue not found' }], isError: true } }
    if (e.tool === 'list_issues') {
      const text = w.lists?.[`${String(e.args.project)}${e.args.cursor ? `#${String(e.args.cursor)}` : ''}`]
      return { value: { content: [{ type: 'text', text: text ?? 'Project not found' }], isError: text === undefined } }
    }
    return { value: { content: [{ type: 'text', text: w.mcpText ?? DRE6_MCP_TEXT }], isError: false } }
  })
  // The engine spells a plugin's { sessionId } address as the session id string before hooks see it.
  const sends: { to: string; text: string }[] = []
  on('session.send', (_, e) => {
    sends.push({ to: e.to, text: e.text })
    return w.delivered === false ? { isDelivered: false, reason: 'target busy' } : { isDelivered: true }
  })
  let nexts = 0
  on('tool.call', (_, e) => {
    nexts += 1
    return w.tool(e as unknown as Record<string, unknown>) as never
  })
  const submits = () => runs.filter(r => r.argv[1] === 'submit')
  return { runs, submits, mcpCalls, sends, nexts: () => nexts, w }
}

test('a state change: next once, authoritative read, ticket_state submit with the contract dedupe key, manager woken', async ($, on) => {
  const w = world(on, { tool: () => ({ result: {}, text: SAVE_CANCEL_TEXT }) })
  const ran = await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'Canceled' })
  expect(w.nexts()).toBe(1)
  expect(w.mcpCalls).toHaveLength(1)
  expect(w.mcpCalls[0]?.server).toBe('claude.ai Linear')
  expect(w.mcpCalls[0]?.tool).toBe('get_issue')
  expect(w.mcpCalls[0]?.args).toEqual({ id: 'DRE-6', fields: ['uuid', 'url', 'title', 'status', 'statusType', 'updatedAt', 'stateHistory'] })
  const [s] = w.submits()
  expect(w.submits()).toHaveLength(1)
  expect(s?.argv).toEqual(['/repo/bin/org', 'submit', '-', '--dedupe', `DRE-6:${PROG}:${CANC}:2026-12-05T11:01:11.171Z`, '--workspace', '/ws', '--session', 'S1'])
  const report = JSON.parse(s?.stdin ?? '{}')
  expect(report.kind).toBe('ticket_state')
  expect(report.before).toEqual({ id: 'DRE-6', stateId: PROG, name: 'In Progress', type: 'started', updatedAt: '2026-12-05T11:01:03.148Z' })
  expect(report.after).toEqual({ id: 'DRE-6', stateId: CANC, name: 'Canceled', type: 'canceled', updatedAt: '2026-12-05T11:01:11.171Z' })
  expect(w.sends).toEqual([{ to: 'TM', text: 'Organizer report E-1 persisted (bet B1, deliverable D1, kind ticket_state). Read pending reports and reconcile using your skills.' }])
  // The original result is kept; a one-paragraph work-report request is appended for a meaningful change.
  expect(ran.text).toBe(SAVE_CANCEL_TEXT)
  expect(ran.context).toHaveLength(1)
  expect(ran.context?.[0]).toMatch(/DRE-6 changed \(In Progress → Canceled, canceled\).*"kind":"work"/)
})

test('the same transition seen again in the session is not submitted twice', async ($, on) => {
  const w = world(on, { tool: () => ({ result: {}, text: SAVE_CANCEL_TEXT }) })
  await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'Canceled' })
  await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'Canceled' })
  expect(w.nexts()).toBe(2)
  expect(w.submits()).toHaveLength(1)
})

test('a no-op save (state already current, history entry old) submits nothing', async ($, on) => {
  const later = JSON.stringify({ ...JSON.parse(SAVE_CANCEL_TEXT), updatedAt: '2026-12-05T15:00:00.000Z' })
  const w = world(on, { tool: () => ({ result: {}, text: later }) })
  const ran = await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'Canceled' })
  expect(w.nexts()).toBe(1)
  expect(w.submits()).toHaveLength(0)
  expect(w.sends).toHaveLength(0)
  expect(ran.context ?? []).toEqual([])
})

test('a failed save (isError) emits nothing and returns the error untouched', async ($, on) => {
  const w = world(on, { tool: () => ({ isError: true, result: 'Invalid state', text: 'Invalid state "Shipped"' }) })
  const ran = await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'Shipped' })
  expect(w.nexts()).toBe(1)
  expect(ran.isError).toBe(true)
  expect(ran.text).toBe('Invalid state "Shipped"')
  expect(w.mcpCalls).toHaveLength(0)
  expect(w.submits()).toHaveLength(0)
  expect(w.sends).toHaveLength(0)
})

test('an unattached session: next once, nothing else', async ($, on) => {
  const w = world(on, { attached: false, tool: () => ({ result: {}, text: SAVE_CANCEL_TEXT }) })
  const ran = await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'Canceled' })
  expect(w.nexts()).toBe(1)
  expect(ran.text).toBe(SAVE_CANCEL_TEXT)
  expect(w.mcpCalls).toHaveLength(0)
  expect(w.runs).toHaveLength(0)
})

test('a non-state Linear call is ignored', async ($, on) => {
  const w = world(on, { tool: () => ({ result: {}, text: '{"issues":[]}' }) })
  await $.tool.call({ tool: 'mcp__claude_ai_Linear__list_issues', team: 'DRE', state: 'Done' })
  await $.tool.call({ tool: SAVE, id: 'DRE-6', title: 'Renamed' })
  expect(w.nexts()).toBe(2)
  expect(w.mcpCalls).toHaveLength(0)
  expect(w.submits()).toHaveLength(0)
})

test('a create submits a context report with the ticket ref', async ($, on) => {
  const w = world(on, { tool: () => ({ result: {}, text: SAVE_CREATE_TEXT }) })
  const ran = await $.tool.call({ tool: SAVE, team: 'DRE', title: 'Write the outreach note' })
  expect(w.nexts()).toBe(1)
  expect(w.mcpCalls).toHaveLength(0)
  const [s] = w.submits()
  expect(s?.argv.slice(0, 3)).toEqual(['/repo/bin/org', 'submit', '-'])
  expect(s?.argv).not.toContain('--dedupe')
  expect(JSON.parse(s?.stdin ?? '{}')).toEqual({
    kind: 'context', text: 'Created Linear ticket DRE-7: Write the outreach note.',
    refs: [{ label: 'DRE-7', uri: 'https://linear.app/daren-dream/issue/DRE-7/write-the-outreach-note' }],
  })
  expect(w.sends[0]?.text).toMatch(/^Organizer report E-1 persisted \(bet B1, deliverable D1, kind context\)/)
  expect(ran.text).toBe(SAVE_CREATE_TEXT)
})

for (const mode of ['refuse', 'throw', 'error'] as const) {
  test(`when $.mcp.call ${mode}s: a fallback note, no guessed state; the session's own get_issue is then recorded`, async ($, on) => {
    const w = world(on, {
      mcp: mode,
      tool: e => ({ result: {}, text: e.tool === GET ? DRE6_TOOL_TEXT : SAVE_CANCEL_TEXT }),
    })
    const ran = await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'Canceled' })
    expect(w.nexts()).toBe(1)
    expect(w.submits()).toHaveLength(0)
    expect(ran.text).toBe(SAVE_CANCEL_TEXT)
    expect(ran.context).toEqual([expect.stringMatching(/Call the Linear get_issue tool for DRE-6 \(include stateHistory\)/)])

    // The session follows the note: the mod records from that observed result.
    const read = await $.tool.call({ tool: GET, id: 'DRE-6' })
    expect(w.nexts()).toBe(2)
    expect(read.text).toBe(DRE6_TOOL_TEXT)
    expect(w.submits()).toHaveLength(1)
    expect(w.submits()[0]?.argv).toContain(`DRE-6:${PROG}:${CANC}:2026-12-05T11:01:11.171Z`)
    expect((read.context ?? []).join('\n')).toMatch(/"kind":"work"/)

    // Only once: the ticket is no longer awaited.
    await $.tool.call({ tool: GET, id: 'DRE-6' })
    expect(w.submits()).toHaveLength(1)
  })
}

test("fallback: the session's own get_issue after a no-op save gets the same freshness check and records nothing", async ($, on) => {
  const later = JSON.stringify({ ...JSON.parse(SAVE_CANCEL_TEXT), updatedAt: '2026-12-05T15:00:00.000Z' })
  const w = world(on, { mcp: 'refuse', tool: e => ({ result: {}, text: e.tool === GET ? DRE6_TOOL_TEXT : later }) })
  await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'Canceled' })
  const read = await $.tool.call({ tool: GET, id: 'DRE-6' })
  expect(w.nexts()).toBe(2)
  expect(w.submits()).toHaveLength(0)
  expect(w.sends).toHaveLength(0)
  expect(read.context ?? []).toEqual([])
})

test('fallback: a deduped submit asks for no work report and wakes nobody', async ($, on) => {
  const w = world(on, {
    mcp: 'refuse', submit: { entryId: 'E-1', revision: 4, deduped: true, spooled: false, requestId: 'r' },
    tool: e => ({ result: {}, text: e.tool === GET ? DRE6_TOOL_TEXT : SAVE_CANCEL_TEXT }),
  })
  await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'Canceled' })
  const read = await $.tool.call({ tool: GET, id: 'DRE-6' })
  expect(w.submits()).toHaveLength(1)
  expect(w.sends).toHaveLength(0)
  expect((read.context ?? []).join('\n')).not.toMatch(/changed|work report/)
})

test("a deduped submit after the mod's own read asks for no work report and wakes nobody", async ($, on) => {
  const w = world(on, { submit: { entryId: 'E-1', revision: 4, deduped: true, spooled: false, requestId: 'r' }, tool: () => ({ result: {}, text: SAVE_CANCEL_TEXT }) })
  const ran = await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'Canceled' })
  expect(w.submits()).toHaveLength(1)
  expect(w.sends).toHaveLength(0)
  expect(ran.context ?? []).toEqual([])
})

test('a get_issue nobody asked for records nothing', async ($, on) => {
  const w = world(on, { tool: () => ({ result: {}, text: DRE6_TOOL_TEXT }) })
  await $.tool.call({ tool: GET, id: 'DRE-6' })
  expect(w.submits()).toHaveLength(0)
})

test('a spooled submit says so and wakes nobody', async ($, on) => {
  const w = world(on, { submit: { spooled: true, requestId: 'submit-abc' }, tool: () => ({ result: {}, text: SAVE_CANCEL_TEXT }) })
  const ran = await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'Canceled' })
  expect(w.sends).toHaveLength(0)
  expect(ran.context?.[0]).toMatch(/spooled \(submit-abc\); run \/org-sync/)
})

test('no tree manager attached: a note, no send', async ($, on) => {
  const w = world(on, { manager: null, tool: () => ({ result: {}, text: SAVE_CREATE_TEXT }) })
  const ran = await $.tool.call({ tool: SAVE, team: 'DRE', title: 'x' })
  expect(w.sends).toHaveLength(0)
  expect(ran.context).toEqual([expect.stringMatching(/no tree manager is attached/)])
})

test("an agent's own `org submit` through Bash wakes the manager; the Bash result is kept", async ($, on) => {
  const out = JSON.stringify({ entryId: 'E-9', revision: 7, spooled: false, requestId: 'submit-y' })
  const w = world(on, { role: 'reviewer', tool: () => ({ result: { stdout: out }, text: out }) })
  const command = `/repo/bin/org submit - --session S1 <<'EOF'\n{"kind":"results","runId":"R1","rawNotes":"n","observations":[{"value":{"kind":"other","text":"t"}}]}\nEOF`
  const ran = await $.tool.call({ tool: 'Bash', command })
  expect(w.nexts()).toBe(1)
  expect(ran.text).toBe(out)
  expect(w.sends).toEqual([{ to: 'TM', text: wakeText('E-9', { betId: 'B1', deliverableId: 'D1' }, 'results') }])
})

test('`org submit <file>` through Bash: the wake takes kind and scope from the persisted entry', async ($, on) => {
  const out = JSON.stringify({ entryId: 'E-9', revision: 7, spooled: false, requestId: 'submit-y' })
  const w = world(on, {
    role: 'bet-manager', entries: [reportEntry('E-8', 'work'), reportEntry('E-9', 'bet_proposal', { betId: 'B2' })],
    tool: () => ({ result: { stdout: out }, text: out }),
  })
  const ran = await $.tool.call({ tool: 'Bash', command: 'cd /ws && bin/org submit proposal.json' })
  expect(ran.text).toBe(out)
  expect(w.runs.map(x => x.argv[1])).toEqual(['read', 'binding'])
  expect(w.sends).toEqual([{ to: 'TM', text: 'Organizer report E-9 persisted (bet B2, deliverable -, kind bet_proposal). Read pending reports and reconcile using your skills.' }])
})

test('other Bash commands, failed submits and replays wake nobody', async ($, on) => {
  const replay = JSON.stringify({ entryId: 'E-9', revision: 7, replayed: true, spooled: false, requestId: 'r' })
  let reply: unknown = { result: {}, text: 'ok' }
  const w = world(on, { tool: () => reply })
  await $.tool.call({ tool: 'Bash', command: 'ls' })
  reply = { isError: true, result: 'x', text: '{"error":"attach first: /org-attach"}' }
  await $.tool.call({ tool: 'Bash', command: 'bin/org submit r.json' })
  reply = { result: {}, text: replay }
  await $.tool.call({ tool: 'Bash', command: 'pnpm org submit r.json' })
  expect(w.nexts()).toBe(3)
  expect(w.sends).toHaveLength(0)
})

test('/org-attach runs `org attach` and stores the binding', async ($, on) => {
  const w = world(on, { attached: false, tool: () => ({ result: {}, text: SAVE_CANCEL_TEXT }) })
  on('session.cwd', () => ({ value: '/home/me/proj' }))
  on('command.register', (_, e) => ({ value: { command: (e as { name: string }).name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/home/me/proj', surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ ...RUN, command: 'org-attach', args: 'execution B1 D1 --org /repo/bin/org' })
  expect(r.text).toMatch(/attached as execution \(bet B1, deliverable D1\), workspace \/home\/me\/proj/)
  expect(w.runs[0]?.argv).toEqual(['/repo/bin/org', 'attach', 'execution', 'B1', 'D1', '--workspace', '/home/me/proj', '--session', 'S1'])
  // Now attached: a transition is recorded.
  await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'Canceled' })
  expect(w.submits()).toHaveLength(1)
})

function commands(on: On) {
  on('command.register', (_, e) => ({ value: { command: (e as { name: string }).name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
}

test('/org-sync replays the spool, reads linked tickets itself and records a changed state', async ($, on) => {
  const w = world(on, { pending: [reportEntry('E-1', 'ticket_state')], tool: () => ({ result: {} }) })
  commands(on)
  await $.session.start({ cwd: '/ws', surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ ...RUN, command: 'org-sync', args: '' })
  expect(w.runs.map(x => x.argv[1])).toEqual(['sync', 'read', 'submit', 'pending', 'binding'])
  expect(w.runs.find(x => x.argv[1] === 'pending')?.argv).toEqual(['/repo/bin/org', 'pending', '--workspace', '/ws'])
  expect(w.mcpCalls.map(c => c.args.id)).toEqual(['DRE-6'])
  expect(w.submits()[0]?.argv).toContain(`DRE-6:${PROG}:${CANC}:2026-12-05T11:01:11.171Z`)
  expect(r.text).toMatch(/spool: 1 replayed, 0 remaining; 1 linked ticket\(s\) checked; 1 report\(s\) pending/)
  expect(w.nexts()).toBe(0)
  // One wake for what is pending; a synced (not just-made) change asks for no work report.
  expect(w.sends.map(x => x.text)).toEqual([
    'Organizer report E-1 persisted (bet B1, deliverable D1, kind ticket_state). Read pending reports and reconcile using your skills.',
  ])
  expect((r.context ?? []).join('\n')).not.toMatch(/work report/)
})

test('/org-sync wakes the manager when an earlier wake was refused', async ($, on) => {
  const w = world(on, { delivered: false, pending: [reportEntry('E-1', 'ticket_state')], tool: () => ({ result: {}, text: SAVE_CANCEL_TEXT }) })
  commands(on)
  await $.session.start({ cwd: '/ws', surface: 'terminal', isInteractive: true })
  const ran = await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'Canceled' })
  expect(ran.context?.[0]).toMatch(/the tree manager was not woken \(target busy\)/)
  expect(w.sends).toHaveLength(1)
  w.w.delivered = true
  const r = await $.command.run({ ...RUN, command: 'org-sync', args: '' })
  // Nothing new to submit (the transition was already sent), and the spool replay is not what wakes.
  expect(w.submits()).toHaveLength(1)
  expect(w.sends).toHaveLength(2)
  expect(w.sends[1]).toEqual({ to: 'TM', text: 'Organizer report E-1 persisted (bet B1, deliverable D1, kind ticket_state). Read pending reports and reconcile using your skills.' })
  expect(r.context ?? []).toEqual([])
})

test('/org-sync sends one short wake for several pending reports', async ($, on) => {
  const w = world(on, { pending: [reportEntry('E-1', 'ticket_state'), reportEntry('E-2', 'work'), reportEntry('E-3', 'review')], tool: () => ({ result: {} }) })
  commands(on)
  await $.session.start({ cwd: '/ws', surface: 'terminal', isInteractive: true })
  await $.command.run({ ...RUN, command: 'org-sync', args: '' })
  expect(w.sends.map(x => x.text)).toEqual(['Organizer: 3 reports are pending (oldest E-1). Read pending reports and reconcile using your skills.'])
})

test('/org-sync skips a transition the workspace already holds', async ($, on) => {
  const w = world(on, { entries: [{ data: { kind: 'report', dedupeKey: `DRE-6:${PROG}:${CANC}:2026-12-05T11:01:11.171Z` } }], tool: () => ({ result: {} }) })
  commands(on)
  await $.session.start({ cwd: '/ws', surface: 'terminal', isInteractive: true })
  await $.command.run({ ...RUN, command: 'org-sync', args: '' })
  expect(w.mcpCalls).toHaveLength(1)
  expect(w.submits()).toHaveLength(0)
  // `org sync` reports 1 replayed, but nothing is pending (an already-applied replay): nobody is woken.
  expect(w.sends).toHaveLength(0)
})

test('a history entry that repeats the same state is not a transition', async ($, on) => {
  const same = JSON.stringify({
    id: 'DRE-6', status: 'In Progress', statusType: 'started', updatedAt: '2026-12-05T11:01:03.177Z',
    stateHistory: [
      { state: { id: PROG, name: 'In Progress', type: 'started' }, startedAt: '2026-12-05T11:00:00.000Z', endedAt: '2026-12-05T11:01:03.148Z' },
      { state: { id: PROG, name: 'In Progress', type: 'started' }, startedAt: '2026-12-05T11:01:03.148Z', endedAt: null },
    ],
  })
  const save = JSON.stringify({ id: 'DRE-6', url: 'u', updatedAt: '2026-12-05T11:01:03.177Z', status: 'In Progress', statusType: 'started' })
  const w = world(on, { mcpText: same, tool: () => ({ result: {}, text: save }) })
  await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'In Progress' })
  expect(w.nexts()).toBe(1)
  expect(w.submits()).toHaveLength(0)
})

test('/org-sync without $.mcp.call asks the session to read the tickets', async ($, on) => {
  const w = world(on, { mcp: 'refuse', tool: () => ({ result: {}, text: DRE6_TOOL_TEXT }) })
  commands(on)
  await $.session.start({ cwd: '/ws', surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ ...RUN, command: 'org-sync', args: '' })
  expect(r.text).toMatch(/1 unreadable/)
  expect(w.submits()).toHaveLength(0)
  expect(r.context).toEqual([expect.stringMatching(/Call the Linear get_issue tool for each/)])
  await $.tool.call({ tool: GET, id: 'DRE-6' })
  expect(w.submits()).toHaveLength(1)
})

test('/org-sync for the tree manager asks it to reconcile pending reports', async ($, on) => {
  const w = world(on, { role: 'tree-manager', tool: () => ({ result: {} }) })
  commands(on)
  await $.session.start({ cwd: '/ws', surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ ...RUN, command: 'org-sync', args: '' })
  expect(w.runs.map(x => x.argv[1])).toEqual(['sync'])
  expect(r.context?.[0]).toMatch(/read the pending reports/)
})

test('/org-report asks for a factual report through the command context', async ($, on) => {
  world(on, { tool: () => ({ result: {} }) })
  commands(on)
  await $.session.start({ cwd: '/ws', surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ ...RUN, command: 'org-report', args: '' })
  expect(r.text).toBe('Organizer: asked this session for a report.')
  expect(r.context?.[0]).toMatch(/"kind":"work".*\/repo\/bin\/org submit <file> --workspace \/ws --session S1/)
})

test('pure helpers', () => {
  expect(parseAttachArgs('bet-manager B1 --workspace "/a b"')).toEqual({ ok: true, role: 'bet-manager', betId: 'B1', deliverableId: undefined, workspace: '/a b', org: undefined, force: false })
  expect(parseAttachArgs("reviewer B1 --workspace '/w/ws one'")).toMatchObject({ ok: true, role: 'reviewer', betId: 'B1', workspace: '/w/ws one' })
  expect(parseAttachArgs('boss').ok).toBe(false)
  expect(parseAttachArgs('').ok).toBe(false)
  expect(isOrgSubmitCommand('/repo/bin/org submit - --session S1')).toBe(true)
  expect(isOrgSubmitCommand('pnpm org submit r.json')).toBe(true)
  expect(isOrgSubmitCommand('pnpm org read')).toBe(false)
  expect(isOrgSubmitCommand('git commit -m "organize submit"')).toBe(false)
  expect(parseSubmitOutput('warn: x\n{"entryId":"E-2","revision":1,"spooled":false,"requestId":"r"}')).toEqual({ entryId: 'E-2', revision: 1, replayed: undefined, spooled: false, requestId: 'r' })
  expect(parseSubmitOutput('{"error":"x"}')).toBeNull()
  // The real CLI pretty-prints its JSON.
  expect(parseSubmitOutput('$ bin/org submit r.json\n{\n  "entryId": "E-3",\n  "revision": 2,\n  "replayed": false,\n  "spooled": false,\n  "requestId": "submit-1"\n}\n')?.entryId).toBe('E-3')
  expect(parseSubmitOutput('{\n  "spooled": true,\n  "requestId": "submit-4b2de1655c547f29",\n  "reason": "no server.json (server not running)"\n}')).toEqual({ spooled: true, entryId: undefined, revision: undefined, replayed: undefined, requestId: 'submit-4b2de1655c547f29', reason: 'no server.json (server not running)' })
  expect(reportKindInCommand('org submit r.json')).toBe('unknown')
  expect(reportKindInCommand(`org submit - <<'EOF'\n{"kind":"work","ticketIds":[]}\nEOF`)).toBe('work')
  const state = { deliverables: [
    { id: 'D1', betId: 'B1', tickets: [{ id: 'DRE-6' }, { id: 'DRE-7' }] },
    { id: 'D2', betId: 'B1', tickets: [{ id: 'DRE-8' }] },
    { id: 'D3', betId: 'B2', tickets: [{ id: 'DRE-9' }] },
  ] }
  expect(linkedTickets(state, { sessionId: 's', role: 'execution', betId: 'B1', deliverableId: 'D1' })).toEqual(['DRE-6', 'DRE-7'])
  expect(linkedTickets(state, { sessionId: 's', role: 'bet-manager', betId: 'B1' })).toEqual(['DRE-6', 'DRE-7', 'DRE-8'])
  // Report entries from `org read` (State) or `org pending` (Entry[]); other entries are skipped.
  const ack = { id: 'E-5', seq: 5, at: 'x', scope: {}, actor: 'TM', data: { kind: 'ack', reportId: 'E-1', disposition: 'applied', summary: '' } }
  expect(reportEntries({ entries: [reportEntry('E-1', 'work'), ack] })).toEqual([{ entryId: 'E-1', kind: 'work', betId: 'B1', deliverableId: 'D1' }])
  expect(reportEntries([reportEntry('E-2', 'review', { betId: 'B2' })])).toEqual([{ entryId: 'E-2', kind: 'review', betId: 'B2' }])
  expect(reportEntries(undefined)).toEqual([])
  expect(pendingWakeText([])).toBeNull()
})

// ---- replay-first: spooled reports the CLI persisted before the live report (CONTRACTS.md "submit order") ----

const PENDING2 = [reportEntry('E-old', 'ticket_state'), reportEntry('E-new', 'work')]
const REJECTED = { file: '/ws/.organizer/pending/r1.json', requestId: 'r1', code: 'not_found', message: 'bet B-x does not exist', status: 404, rejected: '/ws/.organizer/pending/rejected/r1.json' }
/** The CLI's stderr for a live 4xx after a replay (details carry the spool facts). */
const err4xx = (replayed: number, errors: unknown[] = []) => JSON.stringify({ error: { code: 'not_found', message: 'bet B-x does not exist', details: [
  `spoolReplayed: ${replayed}`, 'spoolRemaining: 0', `spoolEntryIds: ${JSON.stringify(replayed ? ['E-old'] : [])}`, ...(errors.length ? [`spoolErrors: ${JSON.stringify(errors)}`] : []),
] } })

test('Bash: a live 4xx after a replay that persisted spooled reports still wakes the manager from `org pending`', async ($, on) => {
  const stderr = err4xx(1)
  const w = world(on, { pending: [reportEntry('E-old', 'ticket_state')], tool: () => ({ isError: true, result: `Exit code 1\n${stderr}`, text: `Exit code 1\n${stderr}` }) })
  const ran = await $.tool.call({ tool: 'Bash', command: 'bin/org --workspace /ws submit bad.json' })
  expect(ran.isError).toBe(true)
  expect(w.runs.map(x => x.argv[1])).toEqual(['pending', 'binding'])
  expect(w.runs[0]?.argv).toEqual(['/repo/bin/org', 'pending', '--workspace', '/ws'])
  expect(w.sends.map(x => x.text)).toEqual([wakeText('E-old', { betId: 'B1', deliverableId: 'D1' }, 'ticket_state')])
  expect(ran.context).toEqual([expect.stringMatching(/this submit failed, but its spool replay ran first\. 1 older spooled report\(s\) were persisted first\./)])
})

test('Bash: a live 4xx with no replay wakes nobody; a rejected spool item is mentioned', async ($, on) => {
  let stderr = err4xx(0)
  const w = world(on, { pending: PENDING2, tool: () => ({ isError: true, result: stderr, text: `Exit code 1\n${stderr}` }) })
  const plain = await $.tool.call({ tool: 'Bash', command: 'bin/org submit bad.json' })
  expect(plain.context ?? []).toEqual([])
  stderr = err4xx(0, [REJECTED])
  const rej = await $.tool.call({ tool: 'Bash', command: 'bin/org submit bad.json' })
  expect(w.runs).toHaveLength(0)
  expect(w.sends).toHaveLength(0)
  expect(rej.context).toEqual([expect.stringMatching(/1 older spooled report\(s\) were rejected by the server and moved to pending\/rejected\/ \(not_found: bet B-x does not exist\)/)])
})

test('Bash: a failed submit whose output holds no readable error falls back to `org pending`', async ($, on) => {
  const w = world(on, { pending: PENDING2, tool: () => ({ isError: true, result: undefined, text: 'Exit code 1' }) })
  await $.tool.call({ tool: 'Bash', command: 'bin/org submit r.json 2>/dev/null' })
  expect(w.runs.map(x => x.argv[1])).toEqual(['pending', 'binding'])
  expect(w.sends.map(x => x.text)).toEqual(['Organizer: 2 reports are pending (oldest E-old). Read pending reports and reconcile using your skills.'])
  // Nothing pending: nobody is woken.
  w.w.pending = []
  await $.tool.call({ tool: 'Bash', command: 'bin/org submit r.json 2>/dev/null' })
  expect(w.sends).toHaveLength(1)
})

test('Bash: a replay stopped by a 5xx says "server error", not "unreachable", and wakes for the persisted ones', async ($, on) => {
  const out = JSON.stringify({ spooled: true, requestId: 'submit-z', reason: 'server error 500: disk full', spoolReplayed: 1, spoolRemaining: 2, spoolEntryIds: ['E-old'],
    spoolErrors: [{ file: 'f', requestId: 'q', code: 'internal', message: 'disk full', status: 500 }] }, null, 2)
  const w = world(on, { pending: [reportEntry('E-old', 'ticket_state')], tool: () => ({ result: { stdout: out }, text: out }) })
  const ran = await $.tool.call({ tool: 'Bash', command: 'bin/org submit r.json' })
  expect(w.sends.map(x => x.text)).toEqual([wakeText('E-old', { betId: 'B1', deliverableId: 'D1' }, 'ticket_state')])
  const note = ran.context?.[0] ?? ''
  expect(note).toMatch(/the local server answered an error \(server error 500: disk full\), so the report was spooled \(submit-z\); run \/org-sync/)
  expect(note).toMatch(/1 older spooled report\(s\) were persisted first\./)
  expect(note).not.toMatch(/unreachable|not woken|rejected/) // the 5xx item stays queued; it was not rejected
})

test('Bash: an unreachable spool with nothing replayed still says unreachable and wakes nobody', async ($, on) => {
  const out = JSON.stringify({ spooled: true, requestId: 'submit-u', reason: 'ECONNREFUSED: connect', spoolReplayed: 0, spoolRemaining: 3, spoolEntryIds: [] })
  const w = world(on, { tool: () => ({ result: { stdout: out }, text: out }) })
  const ran = await $.tool.call({ tool: 'Bash', command: 'bin/org submit r.json' })
  expect(w.sends).toHaveLength(0)
  expect(ran.context?.[0]).toMatch(/the local server was unreachable, so the report was spooled \(submit-u\); run \/org-sync once it is up\. The tree manager was not woken\./)
})

test('Bash: a live report after a replay sends one wake from `org pending`, and names rejected spool items', async ($, on) => {
  const out = JSON.stringify({ entryId: 'E-new', revision: 9, replayed: false, deduped: false, spooled: false, requestId: 'submit-n', spoolReplayed: 1, spoolRemaining: 0,
    spoolEntryIds: ['E-old'], spoolErrors: [REJECTED] })
  const w = world(on, { pending: PENDING2, tool: () => ({ result: { stdout: out }, text: out }) })
  const ran = await $.tool.call({ tool: 'Bash', command: 'bin/org submit r.json' })
  expect(w.runs.map(x => x.argv[1])).toEqual(['pending', 'binding'])
  expect(w.sends.map(x => x.text)).toEqual(['Organizer: 2 reports are pending (oldest E-old). Read pending reports and reconcile using your skills.'])
  expect(ran.context).toEqual([expect.stringMatching(/^Organizer: 1 older spooled report\(s\) were rejected by the server/)])
})

test("the mod's own submit: a live 4xx after a replay wakes from `org pending`; inside /org-sync it does not", async ($, on) => {
  const w = world(on, { submitErr: err4xx(1, [REJECTED]), pending: [reportEntry('E-old', 'ticket_state')], tool: () => ({ result: {}, text: SAVE_CREATE_TEXT }) })
  const ran = await $.tool.call({ tool: SAVE, team: 'DRE', title: 'x' })
  expect(w.sends.map(x => x.text)).toEqual([wakeText('E-old', { betId: 'B1', deliverableId: 'D1' }, 'ticket_state')])
  const note = ran.context?.[0] ?? ''
  expect(note).toMatch(/could not record the context report \(bet B-x does not exist\)/)
  expect(note).toMatch(/1 older spooled report\(s\) were persisted first\. 1 older spooled report\(s\) were rejected/)
})

test("the mod's own submit spooled behind a 5xx-stopped replay: reason in the note, one pending wake", async ($, on) => {
  const w = world(on, {
    submit: { spooled: true, requestId: 'submit-s', reason: 'server error 503: busy', spoolReplayed: 2, spoolRemaining: 1, spoolEntryIds: ['E-a', 'E-b'] },
    pending: [reportEntry('E-a', 'context'), reportEntry('E-b', 'context')],
    tool: () => ({ result: {}, text: SAVE_CANCEL_TEXT }),
  })
  const ran = await $.tool.call({ tool: SAVE, id: 'DRE-6', state: 'Canceled' })
  expect(w.sends.map(x => x.text)).toEqual(['Organizer: 2 reports are pending (oldest E-a). Read pending reports and reconcile using your skills.'])
  expect(ran.context?.[0]).toMatch(/answered an error \(server error 503: busy\), so the report was spooled \(submit-s\); run \/org-sync once it is up\. 2 older spooled report\(s\) were persisted first\.$/)
})

test('isOrgSubmitCommand: global flags before the command, quoted paths, and lookalikes', () => {
  expect(isOrgSubmitCommand('bin/org --workspace /w submit r.json')).toBe(true)
  expect(isOrgSubmitCommand('bin/org --workspace=/w submit r.json')).toBe(true)
  expect(isOrgSubmitCommand('bin/org --workspace "/a b" submit -')).toBe(true)
  expect(isOrgSubmitCommand('"/repo/bin/org" submit r.json')).toBe(true)
  expect(isOrgSubmitCommand("'/repo/bin/org' --workspace /w submit r.json")).toBe(true)
  expect(isOrgSubmitCommand('cd /w && ORG_WORKSPACE=/w bin/org submit -')).toBe(true)
  expect(isOrgSubmitCommand('(bin/org submit r.json)')).toBe(true)
  expect(isOrgSubmitCommand('bin/org --help submit')).toBe(true)
  expect(isOrgSubmitCommand('cd /w&&org submit r.json')).toBe(true)
  expect(isOrgSubmitCommand('x;bin/org submit r.json')).toBe(true)
  expect(isOrgSubmitCommand('bin/org --workspace /w read')).toBe(false)
  expect(isOrgSubmitCommand('bin/org read && echo submit')).toBe(false)
  expect(isOrgSubmitCommand('bin/org --workspace submit')).toBe(false) // `submit` is the flag's value
  expect(isOrgSubmitCommand('git commit -m "organize submit"')).toBe(false)
  expect(isOrgSubmitCommand('bin/organizer submit r.json')).toBe(false)
})

test('parseSubmitError reads the spool facts from the error details', () => {
  expect(parseSubmitError(`Exit code 1\n${err4xx(1, [REJECTED])}`)).toEqual({
    code: 'not_found', message: 'bet B-x does not exist', details: expect.any(Array),
    spool: { replayed: 1, remaining: 0, entryIds: ['E-old'], errors: [REJECTED] },
  })
  expect(parseSubmitError('{"error":{"code":"invalid","message":"unknown flag --x for read","details":[]}}')).toEqual({ code: 'invalid', message: 'unknown flag --x for read', details: [] })
  expect(parseSubmitError('Exit code 1')).toBeNull()
})

test('Bash: a submit whose failure is hidden by a pipeline (exit 0) is still read from its error JSON', async ($, on) => {
  const stderr = err4xx(1)
  const w = world(on, { pending: [reportEntry('E-old', 'ticket_state')], tool: () => ({ result: { stdout: stderr }, text: `${stderr}\ndone` }) })
  const ran = await $.tool.call({ tool: 'Bash', command: 'bin/org submit bad.json 2>&1; echo done' })
  expect(w.sends.map(x => x.text)).toEqual([wakeText('E-old', { betId: 'B1', deliverableId: 'D1' }, 'ticket_state')])
  expect(ran.context?.[0]).toMatch(/this submit failed, but its spool replay ran first/)
})

test('paths with spaces or quotes are one shell word in the texts the mod writes', async () => {
  expect(sh('/w/plain')).toBe('/w/plain')
  expect(sh('/w/ws one')).toBe("'/w/ws one'")
  expect(sh("/w/it's")).toBe("'/w/it'\\''s'")
  expect(TEXT.managerSync('/r/bin/org', '/w/ws one')).toContain("pending --workspace '/w/ws one'")
  expect(TEXT.report('reviewer', '/r a/bin/org', '/w/ws one', 's1')).toContain("'/r a/bin/org' submit <file> --workspace '/w/ws one' --session s1")
})

test('report instructions never ask for a JSON heredoc (Claude Code refuses it live: "brace with quote character")', async () => {
  const texts = [TEXT.workReport('DRE-1', 'Todo → In Progress', '/r/bin/org', '/w', 's1'), ...(['execution', 'reviewer', 'bet-manager', 'tree-manager'] as const).map(r => TEXT.report(r, '/r/bin/org', '/w', 's1'))]
  for (const t of texts) {
    expect(t).not.toMatch(/<<'?EOF/)
    expect(t).toContain('/r/bin/org submit <file> --workspace /w --session s1')
  }
})

// ---- flow 3: initiative, projects and tickets per deliverable; discovery by list_issues {project} ----

const PROJ = { id: 'P-DRE-2', url: 'https://linear.app/daren-dream/project/flow-2', name: 'D1 · the flow' }
const EXPLORE = { id: 'P-DRE-3', url: 'https://linear.app/daren-dream/project/explore-3', name: 'B1 · explore' }
const BET_BINDING = { sessionId: 'S1', role: 'bet-manager', betId: 'B1' }
const TRACK_STATE = {
  bets: [{ id: 'B1', exploreProject: EXPLORE, exploreTickets: [{ id: 'DRE-8', url: 'u8', title: 'prototype', nodeIds: [] }] }],
  deliverables: [
    { id: 'D1', betId: 'B1', linearProject: PROJ, tickets: [{ id: 'DRE-6', url: 'u', title: 't', nodeIds: [] }] },
    { id: 'D2', betId: 'B1', linearProject: null, tickets: [{ id: 'DRE-11', url: 'u11', title: 'x', nodeIds: [] }] },
    { id: 'D9', betId: 'B9', linearProject: { id: 'P-DRE-9', url: 'u', name: 'other bet' }, tickets: [{ id: 'DRE-99', url: 'u', title: 'x', nodeIds: [] }] },
  ],
}
// A real list_issues page shape (verified on team DRE 2026-12-05: { issues, hasNextPage, cursor }), trimmed to the asked fields.
const listText = (ids: string[], more?: string) => JSON.stringify({
  issues: ids.map(id => ({ id, url: `https://linear.app/daren-dream/issue/${id}/x`, title: `title ${id}`, status: 'Todo', statusType: 'unstarted' })),
  hasNextPage: more !== undefined, ...(more ? { cursor: more } : {}),
})

test('trackedLinks: a deliverable binding tracks its tickets and project; a bet binding adds every row plus explore tickets and project', () => {
  expect(trackedLinks(TRACK_STATE, { sessionId: 'S', role: 'execution', betId: 'B1', deliverableId: 'D1' })).toEqual({
    tickets: ['DRE-6'], projects: [{ id: 'P-DRE-2', name: 'D1 · the flow', betId: 'B1', deliverableId: 'D1' }],
  })
  expect(trackedLinks(TRACK_STATE, { sessionId: 'S', role: 'bet-manager', betId: 'B1' })).toEqual({
    tickets: ['DRE-6', 'DRE-11', 'DRE-8'],
    projects: [{ id: 'P-DRE-2', name: 'D1 · the flow', betId: 'B1', deliverableId: 'D1' }, { id: 'P-DRE-3', name: 'B1 · explore', betId: 'B1', deliverableId: null }],
  })
  expect(linkedTickets(TRACK_STATE, { sessionId: 'S', role: 'reviewer', betId: 'B1' })).toContain('DRE-8')
})

test('/org-sync lists each tracked project and names a ticket made there but not linked; then records its status', async ($, on) => {
  const w = world(on, { binding: BET_BINDING, state: TRACK_STATE, lists: { 'P-DRE-2': listText(['DRE-6', 'DRE-12']), 'P-DRE-3': listText(['DRE-8']) }, tool: () => ({ result: {} }) })
  commands(on)
  await $.session.start({ cwd: '/ws', surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ ...RUN, command: 'org-sync', args: '' })
  const lists = w.mcpCalls.filter(c => c.tool === 'list_issues')
  expect(lists.map(c => c.args)).toEqual([
    { project: 'P-DRE-2', fields: ['id', 'url', 'title', 'status', 'statusType'] },
    { project: 'P-DRE-3', fields: ['id', 'url', 'title', 'status', 'statusType'] },
  ])
  // Stored tickets (also DRE-11, whose deliverable has no project yet) and the discovered one are all read.
  expect(w.mcpCalls.filter(c => c.tool === 'get_issue').map(c => c.args.id)).toEqual(['DRE-6', 'DRE-11', 'DRE-8', 'DRE-12'])
  const discovered = w.submits().find(x => x.argv.includes('linear-discovered:P-DRE-2:DRE-12'))
  expect(discovered).toBeDefined()
  const report = JSON.parse(discovered?.stdin ?? '{}')
  expect(report).toEqual({
    kind: 'context',
    text: `Linear ticket DRE-12 ("title DRE-12") is in deliverable D1's Linear project P-DRE-2 (D1 · the flow) but not linked yet; add it to D1's tickets with deliverable.put.`,
    refs: [{ label: 'DRE-12', uri: 'https://linear.app/daren-dream/issue/DRE-12/x' }],
  })
  expect(r.text).toMatch(/2 Linear project\(s\) listed, 1 unlinked ticket\(s\) found; 4 linked ticket\(s\) checked/)
  // No submit wakes on its own inside /org-sync.
  expect(w.sends.length).toBeLessThanOrEqual(1)
})

test('/org-sync: a ticket in the explore project is named for exploreTickets; a known discovery is not resubmitted; pages are followed', async ($, on) => {
  const w = world(on, {
    role: 'bet-manager', state: TRACK_STATE, entries: [{ data: { kind: 'report', dedupeKey: 'linear-discovered:P-DRE-2:DRE-12' } }],
    binding: BET_BINDING, lists: { 'P-DRE-2': listText(['DRE-12']), 'P-DRE-3': listText(['DRE-8'], 'c1'), 'P-DRE-3#c1': listText(['DRE-13']) }, tool: () => ({ result: {} }),
  })
  commands(on)
  await $.session.start({ cwd: '/ws', surface: 'terminal', isInteractive: true })
  await $.command.run({ ...RUN, command: 'org-sync', args: '' })
  const keys = w.submits().flatMap(x => x.argv.filter(a => a.startsWith('linear-discovered:')))
  expect(keys).toEqual(['linear-discovered:P-DRE-3:DRE-13'])
  const report = JSON.parse(w.submits().find(x => x.argv.includes('linear-discovered:P-DRE-3:DRE-13'))?.stdin ?? '{}')
  expect(report.text).toMatch(/bet B1's explore project P-DRE-3 \(B1 · explore\).*add it to B1's exploreTickets with bet.put/)
})

test('/org-sync: an execution session lists only its own deliverable project; an unreadable listing says so', async ($, on) => {
  const w = world(on, { state: TRACK_STATE, lists: {}, tool: () => ({ result: {} }) })
  commands(on)
  await $.session.start({ cwd: '/ws', surface: 'terminal', isInteractive: true })
  const r = await $.command.run({ ...RUN, command: 'org-sync', args: '' })
  expect(w.mcpCalls.filter(c => c.tool === 'list_issues').map(c => c.args.project)).toEqual(['P-DRE-2'])
  expect(w.mcpCalls.filter(c => c.tool === 'get_issue').map(c => c.args.id)).toEqual(['DRE-6'])
  expect((r.context ?? []).join('\n')).toMatch(/could not list the issues of Linear project\(s\) P-DRE-2/)
})

test('creates of a project, an initiative and a ticket in a project are reported with their ids and urls', async ($, on) => {
  let out = ''
  const w = world(on, { role: 'bet-manager', tool: () => ({ result: {}, text: out }) })
  out = JSON.stringify({ id: 'P-DRE-2', url: PROJ.url, name: PROJ.name })
  await $.tool.call({ tool: 'mcp__claude_ai_Linear__save_project', name: PROJ.name, addTeams: ['DRE'], addInitiatives: ['B1 · intent'] })
  out = JSON.stringify({ id: 'init-uuid', url: 'https://linear.app/daren-dream/initiative/b1-intent', name: 'B1 · intent' })
  // `as never`: generated MCP types list only the tools connected when the mod last loaded, which may predate initiatives.
  await $.tool.call({ tool: 'mcp__claude_ai_Linear__save_initiative', name: 'B1 · intent' } as never)
  out = SAVE_CREATE_TEXT
  await $.tool.call({ tool: SAVE, team: 'DRE', title: 'Write the outreach note', project: 'P-DRE-2' })
  out = JSON.stringify({ id: 'P-DRE-2', url: PROJ.url, name: 'renamed' })
  await $.tool.call({ tool: 'mcp__claude_ai_Linear__save_project', id: 'P-DRE-2', name: 'renamed' }) // an update: nothing
  const reports = w.submits().map(x => JSON.parse(x.stdin ?? '{}'))
  expect(reports).toEqual([
    { kind: 'context', text: 'Created Linear project P-DRE-2: D1 · the flow in initiative B1 · intent.', refs: [{ label: 'P-DRE-2', uri: PROJ.url }] },
    { kind: 'context', text: 'Created Linear initiative init-uuid: B1 · intent.', refs: [{ label: 'init-uuid', uri: 'https://linear.app/daren-dream/initiative/b1-intent' }] },
    { kind: 'context', text: 'Created Linear ticket DRE-7: Write the outreach note in project P-DRE-2.', refs: [{ label: 'DRE-7', uri: 'https://linear.app/daren-dream/issue/DRE-7/write-the-outreach-note' }] },
  ])
})
