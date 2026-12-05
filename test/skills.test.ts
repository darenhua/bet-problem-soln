// SPEC §8: ten short skills, examples do the teaching. This file checks every SKILL.md and the
// three role files against the §8 table (parsed from SPEC.md) and the CLI table in docs/CONTRACTS.md.
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const SKILLS_DIR = '.claude/skills';
const AGENTS_DIR = '.claude/agents';

// ---------------------------------------------------------------- parsing helpers

/** Minimal frontmatter parser: `key: value` lines between the leading `---` fences (no YAML dependency). */
export function frontmatter(text: string): { data: Record<string, string>; body: string } | null {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!m) return null;
  const data: Record<string, string> = {};
  for (const line of m[1].split('\n')) {
    if (!line.trim()) continue;
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) return null;
    data[kv[1]] = kv[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return { data, body: m[2] };
}

/** Split a Markdown body into `##` sections (text before the first heading is returned as preamble). */
export function sections(body: string): { preamble: string; list: { heading: string; text: string }[] } {
  const lines = body.split('\n');
  const list: { heading: string; text: string }[] = [];
  const pre: string[] = [];
  for (const line of lines) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h && !line.startsWith('###')) list.push({ heading: h[1], text: '' });
    else if (list.length) list[list.length - 1].text += line + '\n';
    else pre.push(line);
  }
  return { preamble: pre.join('\n'), list: list.map(s => ({ ...s, text: s.text.trim() })) };
}

/** Abbreviations that never end a sentence. `etc.` is deliberately absent: it often does. */
const ABBREVIATIONS = ['e.g.', 'i.e.', 'vs.', 'cf.', 'approx.'];

/** Sentence count: inline code, links and abbreviations are neutralized, then split on . ! ? followed by space or end. */
export function countSentences(text: string): number {
  let t = text.replace(/```[\s\S]*?```/g, ' CODE ');
  t = t.replace(/`[^`]*`/g, 'CODE');
  t = t.replace(/!?\[([^\]]*)\]\([^)]*\)/g, (_m, label: string) => label.replace(/[.!?]/g, ''));
  for (const a of ABBREVIATIONS) t = t.replace(new RegExp(`(^|[^\\w])${a.replace(/\./g, '\\.')}`, 'gi'), (_m, pre: string) => pre + a.replace(/\./g, ''));
  t = t.replace(/\b(\w)\.(\w)\./g, '$1$2'); // stray two-letter dotted abbreviations
  t = t.replace(/(\d)\.(\d)/g, '$1$2'); // decimals / versions
  t = t.replace(/\s+/g, ' ').trim();
  if (!t) return 0;
  const parts = t.split(/[.!?]+["'”’)\]]*(?=\s|$)/).map(s => s.trim()).filter(s => /[A-Za-z0-9]/.test(s));
  return parts.length;
}

/** Relative Markdown links `[label](target)` (http links excluded). */
export function relativeLinks(text: string): string[] {
  return [...text.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)].map(m => m[1]).filter(u => !/^[a-z]+:/i.test(u));
}

/** The §8 table: skill name -> { role, headings, example file }. */
function specSkillTable(): Map<string, { role: string; headings: string[]; example: string }> {
  const spec = read('SPEC.md');
  const start = spec.indexOf('## 8. Skills');
  const end = spec.indexOf('### 8.1', start);
  const rows = spec.slice(start, end).split('\n').filter(l => l.startsWith('| ') && l.includes('SKILL.md'));
  const table = new Map<string, { role: string; headings: string[]; example: string }>();
  for (const row of rows) {
    const cells = row.split('|').slice(1, -1).map(c => c.trim());
    const name = /\[([\w-]+)\/SKILL\.md\]/.exec(cells[1])![1];
    const headings = cells[2].replace(/^Purpose and heading categories:?\s*/i, '').split(';').map(h => h.trim()).filter(Boolean);
    const example = /\]\(([^)]+)\)/.exec(cells[3])![1];
    table.set(name, { role: cells[0], headings, example });
  }
  return table;
}

/** CLI subcommands declared in docs/CONTRACTS.md's CLI table. */
function cliSubcommands(): Set<string> {
  const doc = read('docs/CONTRACTS.md');
  return new Set([...doc.matchAll(/^\| `org (\w+)/gm)].map(m => m[1]));
}

const SLASH_COMMANDS = new Set(['/org-attach', '/org-report', '/org-sync']);
const BOILERPLATE = [
  /\byou are an? (helpful|expert|ai)\b/i,
  /\bas an ai\b/i,
  /\bhelpful assistant\b/i,
  /\bthink step[- ]by[- ]step\b/i,
  /\bbest practices\b/i,
  /\bbe (thorough|concise|helpful)\b/i,
  /\blet me\b/i,
  /\bi will\b/i,
  /\bin conclusion\b/i,
  /\bmake sure to\b/i,
  /\balways strive\b/i,
];

const skillTable = specSkillTable();
const skillDirs = readdirSync(join(ROOT, SKILLS_DIR), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort();

// ---------------------------------------------------------------- helper self-tests

describe('sentence counter', () => {
  it('counts plain sentences', () => {
    expect(countSentences('One. Two! Three?')).toBe(3);
    expect(countSentences('Only one sentence here.')).toBe(1);
    expect(countSentences('No final period')).toBe(1);
    expect(countSentences('Do X, etc. Do Y. Do Z.')).toBe(3);
    expect(countSentences('Read the canonical state. Record the number. Stop.')).toBe(3);
  });
  it('ignores abbreviations, inline code, link targets, decimals and closing quotes', () => {
    expect(countSentences('Use a short ID, e.g. a UUID, i.e. stable. Compare vs. baseline.')).toBe(2);
    expect(countSentences('Run `bin/org submit report.json` now. Then read `state.json`.')).toBe(2);
    expect(countSentences('Read [the example](../../../examples/07-explore-bet.md) when it matches.')).toBe(1);
    expect(countSentences('Version 2.1.337 is installed. It works.')).toBe(2);
    expect(countSentences('They said “closer.” Then they stopped.')).toBe(2);
  });
});

describe('frontmatter parser', () => {
  it('reads key/value pairs and rejects malformed blocks', () => {
    expect(frontmatter('---\nname: x\ndescription: y z\n---\nbody')?.data).toEqual({ name: 'x', description: 'y z' });
    expect(frontmatter('no frontmatter')).toBeNull();
  });
});

// ---------------------------------------------------------------- skills

describe('SPEC §8 skills', () => {
  it('the §8 table lists exactly ten skills', () => {
    expect(skillTable.size).toBe(10);
  });

  it('exactly ten skill folders exist and match the §8 table', () => {
    expect(skillDirs).toEqual([...skillTable.keys()].sort());
  });

  it('there is no execution-agent skill', () => {
    for (const name of skillDirs) {
      expect(name).not.toMatch(/execut/i);
      expect(skillTable.get(name)?.role).not.toMatch(/execution/i);
    }
  });

  for (const [name, row] of skillTable) {
    describe(name, () => {
      const path = `${SKILLS_DIR}/${name}/SKILL.md`;
      const text = existsSync(join(ROOT, path)) ? read(path) : '';
      const fm = frontmatter(text);
      const sec = sections(fm?.body ?? '');

      it('has frontmatter with name (matching folder) and description', () => {
        expect(fm, 'frontmatter').not.toBeNull();
        expect(fm!.data.name).toBe(name);
        expect(fm!.data.description?.length ?? 0).toBeGreaterThan(20);
        expect(countSentences(fm!.data.description)).toBeLessThanOrEqual(2);
      });

      it('has the §8 headings in order, then ## Examples, and nothing else', () => {
        expect(sec.list.map(s => s.heading)).toEqual([...row.headings, 'Examples']);
        expect(sec.preamble.trim(), 'no body before the first ## heading').toBe('');
        expect(text).not.toMatch(/^#\s/m);
        expect(text).not.toMatch(/^###/m);
      });

      it('has at most two sentences of body per heading', () => {
        for (const s of sec.list) {
          const n = countSentences(s.text);
          expect(n, `## ${s.heading}`).toBeGreaterThanOrEqual(1);
          expect(n, `## ${s.heading}: ${s.text}`).toBeLessThanOrEqual(2);
        }
      });

      it('## Examples links the §8 worked example (resolving) in one sentence', () => {
        const ex = sec.list.find(s => s.heading === 'Examples')!;
        expect(countSentences(ex.text)).toBe(1);
        expect(ex.text).toMatch(/\bwhen\b/i);
        const links = relativeLinks(ex.text);
        expect(links.length).toBeGreaterThanOrEqual(1);
        for (const l of links) {
          const target = resolve(ROOT, SKILLS_DIR, name, l.split('#')[0]);
          expect(existsSync(target), `${l} resolves`).toBe(true);
        }
        const expected = resolve(ROOT, row.example);
        expect(links.map(l => resolve(ROOT, SKILLS_DIR, name, l.split('#')[0]))).toContain(expected);
      });

      it('has no generic agent boilerplate', () => {
        for (const re of BOILERPLATE) expect(text, String(re)).not.toMatch(re);
      });

      it('names only real CLI subcommands and slash commands, never a Linear CLI or a hard-coded MCP prefix', () => {
        const cli = cliSubcommands();
        for (const m of text.matchAll(/`(?:bin\/)?org (\w+)/g)) expect(cli.has(m[1]), `org ${m[1]}`).toBe(true);
        for (const m of text.matchAll(/(?<![\w/.])\/org-[\w-]+/g)) expect(SLASH_COMMANDS.has(m[0]), m[0]).toBe(true);
        expect(text).not.toMatch(/mcp__/);
        expect(text).not.toMatch(/linear cli|`linear |\blinear-cli\b/i);
      });

      it('does not define BEH or CAP', () => {
        expect(text).not.toMatch(/\b(BEH|CAP)\b\s*(=|means|is|stands for|:)/);
      });
    });
  }
});

// ---------------------------------------------------------------- role files

const ROLE_FILES: Record<string, string> = { 'tree-manager': 'Tree manager', 'bet-manager': 'Bet manager', reviewer: 'Reviewer' };

/** Skills a role file declares: backticked names on its `Skills:` line. */
function declaredSkills(body: string): string[] {
  const line = body.split('\n').find(l => /^Skills:/.test(l)) ?? '';
  return [...line.matchAll(/`([\w-]+)`/g)].map(m => m[1]);
}

describe('SPEC §8 role definitions', () => {
  it('exactly three role files exist', () => {
    const files = readdirSync(join(ROOT, AGENTS_DIR)).filter(f => f.endsWith('.md')).sort();
    expect(files).toEqual(Object.keys(ROLE_FILES).map(r => `${r}.md`).sort());
  });

  for (const [role, specRole] of Object.entries(ROLE_FILES)) {
    describe(role, () => {
      const text = read(`${AGENTS_DIR}/${role}.md`);
      const fm = frontmatter(text);

      it('has frontmatter name and description', () => {
        expect(fm).not.toBeNull();
        expect(fm!.data.name).toBe(role);
        expect(fm!.data.description?.length ?? 0).toBeGreaterThan(10);
      });

      it('declares exactly the skills the §8 table assigns to its role, all of which exist', () => {
        const declared = declaredSkills(fm!.body);
        const expected = [...skillTable].filter(([, r]) => r.role === specRole).map(([n]) => n);
        expect(declared.sort()).toEqual(expected.sort());
        for (const s of declared) expect(existsSync(join(ROOT, SKILLS_DIR, s, 'SKILL.md')), s).toBe(true);
      });

      it('mentions no skill outside its own set', () => {
        const own = new Set(declaredSkills(fm!.body));
        for (const s of skillTable.keys()) if (!own.has(s)) expect(text.includes(s), `${role} mentions ${s}`).toBe(false);
      });

      it('names only real CLI subcommands and slash commands, and no hard-coded MCP prefix', () => {
        const cli = cliSubcommands();
        for (const m of text.matchAll(/`(?:bin\/)?org (\w+)/g)) expect(cli.has(m[1]), `org ${m[1]}`).toBe(true);
        for (const m of text.matchAll(/(?<![\w/.])\/org-[\w-]+/g)) expect(SLASH_COMMANDS.has(m[0]), m[0]).toBe(true);
        expect(text).not.toMatch(/mcp__/);
      });

      it('stays short (routing instructions, not a master prompt)', () => {
        expect(countSentences(fm!.body)).toBeLessThanOrEqual(8);
      });
    });
  }

  it('the three roles partition all ten skills', () => {
    const all = Object.keys(ROLE_FILES).flatMap(r => declaredSkills(frontmatter(read(`${AGENTS_DIR}/${r}.md`))!.body));
    expect(all.sort()).toEqual([...skillTable.keys()].sort());
  });
});
