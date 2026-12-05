#!/usr/bin/env node
// The user's own messages in the Claude Code sessions of a repository: the tree manager reads them as intent when
// the user says "read my codebase at <path>". Code and Claude's replies show what was built, never the user's intent.
//
//   node scripts/user-turns.mjs <repo path> [--since <ISO>] [--max-chars <n>] [--projects-dir <dir>]
//
// Prints one JSON value: { repo, projectsDir, files, turns: [{ file, line, sessionId, at, cwd, text, pasted?, command? }] }.
// `file:line` is the source to quote. A "type":"user" line is a user turn only when a person sent it: tool results,
// hook feedback (isMeta), compaction summaries, subagent turns (isSidechain), task notifications, messages a plugin sent
// (the organizer's own wakes are such messages), SDK prompts, local command output and interrupts are skipped.
// Sessions are matched by each line's cwd (the repo or a directory under it), not by the project folder name alone.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/** Claude Code names a project folder after its cwd with every character other than a letter or digit as "-". */
export const projectDirName = (p) => p.replace(/[^A-Za-z0-9]/g, '-');

const NOISE = /^\s*(<local-command-std(out|err)>|<task-notification>|<command-stdout>|\[Request interrupted|Caveat: The messages below)/;

/** The user's text in one parsed transcript line, or null when the line is not a turn a person sent. */
export function userText(o) {
  if (!o || o.type !== 'user' || o.isMeta || o.isSidechain || o.isCompactSummary || o.isVisibleInTranscriptOnly || o.toolUseResult) return null;
  if (o.origin && o.origin.kind !== 'human') return null;
  if (!o.origin && (o.promptSource === 'sdk' || o.promptSource === 'system')) return null;
  const c = o.message?.content;
  const blocks = typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : [];
  if (blocks.some((b) => b?.type === 'tool_result')) return null;
  let text = blocks.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n');
  text = text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
  if (!text || NOISE.test(text)) return null;
  const name = /<command-name>\s*([^<]*?)\s*<\/command-name>/.exec(text);
  if (name) {
    // A slash command the user typed: only its arguments can carry intent.
    const args = (/<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1] ?? '').trim();
    if (!args) return null;
    return { text: `${name[1].startsWith('/') ? name[1] : `/${name[1]}`} ${args}`, command: true };
  }
  return { text, ...(/<pasted_content\b/.test(text) ? { pasted: true } : {}) };
}

const under = (cwd, repo) => typeof cwd === 'string' && (cwd === repo || cwd.startsWith(repo.endsWith('/') ? repo : `${repo}/`));

/** Every user turn sent in a session whose cwd is `repo` or below it, oldest first. */
export function userTurns(repo, { projectsDir = join(homedir(), '.claude', 'projects'), since, maxChars } = {}) {
  const root = resolve(repo);
  const prefix = projectDirName(root);
  const dirs = existsSync(projectsDir)
    ? readdirSync(projectsDir, { withFileTypes: true }).filter((d) => d.isDirectory() && (d.name === prefix || d.name.startsWith(`${prefix}-`))).map((d) => join(projectsDir, d.name))
    : [];
  const files = dirs.flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.jsonl')).map((f) => join(d, f))).sort();
  const turns = [];
  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((raw, i) => {
      if (!raw.trim()) return;
      let o;
      try { o = JSON.parse(raw); } catch { return; }
      if (!under(o.cwd, root)) return;
      if (since && typeof o.timestamp === 'string' && o.timestamp < since) return;
      const t = userText(o);
      if (!t) return;
      const text = maxChars && t.text.length > maxChars ? `${t.text.slice(0, maxChars)}…` : t.text;
      turns.push({ file, line: i + 1, sessionId: o.sessionId ?? null, at: o.timestamp ?? null, cwd: o.cwd, ...t, text });
    });
  }
  turns.sort((a, b) => String(a.at).localeCompare(String(b.at)) || a.file.localeCompare(b.file) || a.line - b.line);
  return { repo: root, projectsDir, files: files.length, turns };
}

function main(argv) {
  const pos = [];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { const v = argv[++i]; if (v === undefined) fail(`${a} needs a value`); return v; };
    if (a === '--since') opts.since = val();
    else if (a === '--max-chars') opts.maxChars = Number(val());
    else if (a === '--projects-dir') opts.projectsDir = resolve(val());
    else if (a.startsWith('--')) fail(`unknown flag ${a}`);
    else pos.push(a);
  }
  if (pos.length !== 1) fail('usage: user-turns.mjs <repo path> [--since <ISO>] [--max-chars <n>] [--projects-dir <dir>]');
  process.stdout.write(JSON.stringify(userTurns(pos[0], opts), null, 2) + '\n');
}

function fail(message) {
  process.stderr.write(JSON.stringify({ error: { code: 'invalid', message, details: [] } }) + '\n');
  process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('/user-turns.mjs')) main(process.argv.slice(2));
