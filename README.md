# Build Organizer v3

Start with [SPEC.md](SPEC.md). It replaces v2 and is the implementation contract. Copy this folder into a new or existing local repository and give the following prompt to Claude Code:

> Read SPEC.md and the linked skills and examples. Implement the minimal organizer end-to-end following the DAG. Use one shared contract, pure reducer/selectors and JSON-only persistence. Keep the browser read-only with copy prompts. Use Claude Code's installed mod-authoring guidance and generated types to build the one messenger plugin; use the Linear MCP already connected in Claude Code (DREAM workspace) for all ticket work, and verify its actual tool names and result fields with read-only calls, don't assume them. Run the three organizer roles as subagents in an isolated fixture workspace to validate the skills, including a user correction, parallel bets, ticket progress and authoritative outcome results. Do not build the writing agent itself, invent real results, create live Linear tickets for testing without approval, launch production sessions automatically, or write the production tree until I approve the initial data. Test the complete loop. Keep all ten skills concise, with examples in separate files. Report actual integration blockers and leave the manual fallback usable.

Contents:
- `SPEC.md`: full architecture, contracts, state machine, mod flow, implementation DAG, acceptance tests.
- `.claude/skills/*/SKILL.md`: ten concise starting skill drafts (no execution-agent skill).
- `.claude/agents/*.md`: three role definitions for Claude Code subagent fixture testing and manual role sessions.
- `examples/*.md`: ten worked examples plus index, with realistic but fictional writing-agent data, corrections, evidence and handoff.
- `examples/seed-state.json`: illustrative starting tree and three concurrent bets, with no claimed results or ticket mutations.

The pack is a specification and skill starter kit, not implemented software. Test it in the user's installed environment before relying on mod and Linear integration. Never copy the fictional result examples into actual workspace history.
