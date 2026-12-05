import type { Register } from 'claude-code'

// Throwaway spike for Organizer v3 (SPEC.md "Spike first"). Writes what it observed to LOG.
const LOG = '/tmp/claude-1000/s/604217136707/scratchpad/org-spike-log.json'
const LINEAR = /^mcp__claude_ai_Linear__/

let entries = 0
const log: unknown[] = []
async function record($: any, row: Record<string, unknown>) {
  log.push({ at: new Date().toISOString(), ...row })
  try { await $.fs.write(LOG, JSON.stringify(log, null, 2)) } catch (err) { $.ui.log(`org-spike log failed: ${String(err)}`, { to: 'debug' }) }
}

export const register: Register = on => {
  on('tool.call', { tool: LINEAR }, async ($, e, next) => {
    entries += 1
    const depth = entries
    const ran = await next(e)
    const args = e as unknown as Record<string, unknown>
    const id = typeof args.id === 'string' ? args.id : undefined
    const row: Record<string, unknown> = { depth, tool: e.tool, args, isError: ran.isError ?? false, deny: ran.deny, resultText: (ran.text ?? '').slice(0, 2000) }
    if (ran.deny === undefined && !ran.isError && id) {
      try {
        const read = await $.mcp.call('claude.ai Linear', 'get_issue', { id, fields: ['uuid', 'url', 'status', 'statusType', 'updatedAt', 'stateHistory'] })
        row.mcpCall = read
      } catch (err) { row.mcpCallError = String(err) }
      try {
        const p = await $.process.run(['node', '-e', 'process.stdout.write(String(process.pid))'])
        row.processRun = { exitCode: p.exitCode, stdout: p.stdout }
      } catch (err) { row.processRunError = String(err) }
    }
    row.entriesAfter = entries
    await record($, row)
    if (ran.deny !== undefined) return ran
    const note = `org-spike: observed ${e.tool} (hook entry ${depth}, entries now ${entries}); mcp.call ${row.mcpCall ? 'ok' : row.mcpCallError ? 'failed' : 'skipped'}; process.run ${row.processRun ? 'ok' : 'skipped'}.`
    return { ...ran, context: [...(ran.context ?? []), note] }
  })

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'org-spike-send', description: 'Spike: send a wake to a session id' })
    return started
  })

  on('command.run', { command: 'org-spike-send' }, async ($, e) => {
    const sessionId = e.args.trim()
    if (!sessionId) return { text: `this session: ${await $.session.id()}` }
    const sent = await $.session.send({ to: { sessionId }, text: 'org-spike wake: please reply "spike wake received".' })
    await record($, { send: sessionId, sent })
    return { text: `session.send → ${JSON.stringify(sent)}` }
  })
}
