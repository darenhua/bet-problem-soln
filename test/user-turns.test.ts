// scripts/user-turns.mjs: the tree manager's source of the user's intent when told "read my codebase at <path>".
// Synthetic transcripts only (never real lines from ~/.claude/projects).
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(ROOT, 'scripts/user-turns.mjs');
const REPO = '/work/my_app.v2';
const dash = (p: string) => p.replace(/[^A-Za-z0-9]/g, '-');

let t = 0;
const line = (o: Record<string, unknown>) => JSON.stringify({ sessionId: 's1', cwd: REPO, timestamp: `2026-12-01T10:00:${String(t++).padStart(2, '0')}Z`, ...o });
const human = (content: unknown, extra: Record<string, unknown> = {}) => line({ type: 'user', origin: { kind: 'human' }, promptSource: 'typed', message: { role: 'user', content }, ...extra });

function projects(): string {
  const dir = mkdtempSync(join(tmpdir(), 'user-turns-'));
  const main = join(dir, dash(REPO));
  mkdirSync(main);
  writeFileSync(join(main, 's1.jsonl'), [
    human('I want the importer to keep the original file names.'),
    line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'I built the importer.' }] } }),
    line({ type: 'user', toolUseResult: {}, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }] } }),
    line({ type: 'user', isMeta: true, message: { role: 'user', content: 'Stop hook feedback: keep going' } }),
    line({ type: 'user', isCompactSummary: true, isVisibleInTranscriptOnly: true, message: { role: 'user', content: 'This session is being continued from a previous conversation' } }),
    line({ type: 'user', origin: { kind: 'plugin', name: 'organizer-messenger' }, promptSource: 'system', message: { role: 'user', content: 'Organizer report E-1 persisted (bet B, deliverable D, kind work). Read pending reports and reconcile using your skills.' } }),
    line({ type: 'user', origin: { kind: 'task-notification' }, promptSource: 'system', message: { role: 'user', content: '<task-notification>\n<task-id>a</task-id></task-notification>' } }),
    line({ type: 'user', isSidechain: true, message: { role: 'user', content: 'subagent brief' } }),
    line({ type: 'user', message: { role: 'user', content: '<local-command-stdout>cleared</local-command-stdout>' } }),
    line({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } }),
    line({ type: 'user', promptSource: 'sdk', message: { role: 'user', content: 'automated prompt' } }),
    line({ type: 'user', message: { role: 'user', content: '<command-name>/clear</command-name><command-args></command-args>' } }),
    human('<command-message>loop</command-message><command-name>/loop</command-name><command-args>check the import every hour</command-args>'),
    human([{ type: 'image', source: {} }, { type: 'text', text: 'This screen is wrong <system-reminder>noise</system-reminder>' }]),
    human('<pasted_content id="p1">notes I wrote</pasted_content> keep these', { promptSource: 'queued' }),
    line({ type: 'user', message: { role: 'user', content: 'older transcript without origin' } }),
    'not json',
  ].join('\n'));
  // A session started in a subdirectory of the repo lands in its own folder; a sibling repo shares the prefix.
  const sub = join(dir, dash(`${REPO}/packages/api`));
  mkdirSync(sub);
  writeFileSync(join(sub, 's2.jsonl'), human('The API must stay read-only.', { cwd: `${REPO}/packages/api`, sessionId: 's2' }));
  const sibling = join(dir, dash(`${REPO}-old`));
  mkdirSync(sibling);
  writeFileSync(join(sibling, 's3.jsonl'), human('sibling repo intent', { cwd: `${REPO}-old`, sessionId: 's3' }));
  return dir;
}

const run = (args: string[]) => JSON.parse(execFileSync('node', [SCRIPT, ...args], { encoding: 'utf8' }));

describe('scripts/user-turns.mjs', () => {
  const dir = projects();

  it('keeps only what the user sent, with its file and line as the source', () => {
    const out = run([REPO, '--projects-dir', dir]);
    expect(out.turns.map((x: { text: string }) => x.text)).toEqual([
      'I want the importer to keep the original file names.',
      '/loop check the import every hour',
      'This screen is wrong',
      '<pasted_content id="p1">notes I wrote</pasted_content> keep these',
      'older transcript without origin',
      'The API must stay read-only.',
    ]);
    const first = out.turns[0];
    expect(first.file).toBe(join(dir, dash(REPO), 's1.jsonl'));
    expect(first.line).toBe(1);
    expect(first.sessionId).toBe('s1');
    expect(out.turns[1].command).toBe(true);
    expect(out.turns[3].pasted).toBe(true);
  });

  it('never returns Claude replies, tool results, hook feedback, plugin wakes or a sibling repo', () => {
    const text = JSON.stringify(run([REPO, '--projects-dir', dir]).turns);
    for (const s of ['I built the importer', 'Stop hook', 'continued from a previous', 'Organizer report', 'task-notification', 'subagent brief', 'cleared', 'interrupted', 'automated prompt', '/clear', 'sibling repo intent', 'noise'])
      expect(text, s).not.toContain(s);
  });

  it('filters by --since and clips with --max-chars', () => {
    const out = run([REPO, '--projects-dir', dir, '--since', '2026-12-01T10:00:13Z', '--max-chars', '10']);
    expect(out.turns.map((x: { text: string }) => x.text)).toEqual(['This scree…', '<pasted_co…', 'older tran…', 'The API mu…']);
  });

  it('a repo with no sessions gives no turns; a bad flag fails with a JSON error', () => {
    expect(run(['/nowhere', '--projects-dir', dir]).turns).toEqual([]);
    const r = spawnSync('node', [SCRIPT, REPO, '--bogus'], { encoding: 'utf8' });
    expect(r.status).toBe(1);
    expect(JSON.parse(r.stderr).error.message).toMatch(/unknown flag --bogus/);
  });
});
