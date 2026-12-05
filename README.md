# Organizer v3

## Run it

Everything is local. The workspace is this folder; `.organizer/` is git-ignored.

```sh
pnpm install
pnpm build                          # the UI, served from dist/
bin/org init                        # creates an empty .organizer/
bin/org serve                       # single-writer server and UI on http://localhost:4317 (keep it running)
```

A workspace elsewhere works too: pass `--workspace <dir>` (or set `ORG_WORKSPACE`) on every command, e.g.
`/abs/path/to/bin/org init --workspace <dir>`. The CLI refuses flags a command does not read, so a typo such as
`--worksapce` fails instead of falling back to another workspace. Start prompts (from `bin/org prompt` or the page)
name the CLI by its absolute path and the workspace by `--workspace`, so they work from any cwd.

Start each role session by hand, with the messenger mod loaded:

```sh
claude --plugin-dir plugin
```

Then attach each session in Claude Code:

```
/org-attach tree-manager
/org-attach bet-manager B-XXX
/org-attach execution B-XXX D-XXX
/org-attach reviewer B-XXX
```

- **First session.** Copy the seed prompt with `bin/org prompt tree-manager --purpose seed --text` and paste it with your rant into the tree-manager session. The page has the same prompt behind its copy buttons.
- **Commit the tree.** The tree manager proposes a seed tree and waits for your corrections. It applies the tree only after you accept it.
- **After that.** The page shows pending reports, follow-ups, the tree and the bets. Copy any role's start prompt from there.
- **Linear.** Ticket work goes through the Linear MCP already connected in Claude Code. The mod turns ticket transitions into reports.
- **If the mod is not loaded,** the fallback is manual: `bin/org submit report.json`, then `/org-sync` or `bin/org sync`.

Checks:

```sh
pnpm test            # core, shell, selectors, skills/examples, end-to-end loop
pnpm typecheck
pnpm test:plugin     # validates the mod and runs its tests (claude plugin test)
```

Live checks against real Linear and real sessions, automated: `LIVE_TICKET=<approved ticket> sh scripts/live-checks.sh` (`docs/LIVE-CHECKS.md`).

Docs: `docs/CONTRACTS.md` (seams), `docs/LINEAR-MCP.md` (verified Linear calls), `docs/SPIKE.md` (mod spike), `docs/COVERAGE.md` (spec ↔ tests), `plugin/README.md` (the mod).

## How it was specified

Start with [SPEC.md](SPEC.md). It replaces v2 and is the implementation contract. Copy this folder into a new or existing local repository and give the following prompt to Claude Code:

> Read SPEC.md and the linked skills and examples. Implement the minimal organizer end-to-end following the DAG. Use one shared contract, pure reducer/selectors and JSON-only persistence. Keep the browser read-only with copy prompts. Use Claude Code's installed mod-authoring guidance and generated types to build the one messenger plugin; use the Linear MCP already connected in Claude Code (DREAM workspace) for all ticket work, and verify its actual tool names and result fields with read-only calls, don't assume them. Run the three organizer roles as subagents in an isolated fixture workspace to validate the skills, including a user correction, parallel bets, ticket progress and authoritative outcome results. Do not build the writing agent itself, invent real results, create live Linear tickets for testing without approval, launch production sessions automatically, or write the production tree until I approve the initial data. Test the complete loop. Keep all ten skills concise, with examples in separate files. Report actual integration blockers and leave the manual fallback usable.

Contents:
- `SPEC.md`: full architecture, contracts, state machine, mod flow, implementation DAG, acceptance tests.
- `.claude/skills/*/SKILL.md`: ten concise starting skill drafts (no execution-agent skill).
- `.claude/agents/*.md`: three role definitions for Claude Code subagent fixture testing and manual role sessions.
- `examples/*.md`: ten worked examples plus index, with realistic but fictional writing-agent data, corrections, evidence and handoff.
- `examples/seed-state.json`: illustrative starting tree and three concurrent bets, with no claimed results or ticket mutations.

The pack began as a specification and skill starter kit; the organizer is now implemented here (see "Run it" above). The live mod path and live Linear transitions are verified automatically (docs/LIVE-CHECKS.md). The real workspace was reset to empty on 2026-12-05 so the user can run every flow himself; the first tree and bet B-CAP are archived in `.organizer-archive/` (git-ignored), and the rants are kept in `rants/`. Phase 09, a real person using the flow, is left (docs/COVERAGE.md U5). Never copy the fictional result examples into actual workspace history.
