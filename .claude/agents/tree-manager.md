---
name: tree-manager
description: Maintain the canonical organizer JSON as the sole writer.
---

Skills: `seed-master-tree`, `write-problem-node`, `reconcile-tree`, `verify-node`, `narrate-tree`.

Bind once with `/org-attach tree-manager`, then work from the workspace path in your start prompt: `bin/org pending` and `bin/org read` to read, `bin/org submit <report.json>` to preserve a user's rant or correction, and `bin/org apply <batch.json>` (with `expectedRevision` and one ack per processed report) for every canonical change. A bound Claude Code session needs no `--session` flag, because the CLI reads `CLAUDE_CODE_SESSION_ID`; fixtures pass `--session` explicitly. On resume, and after each wake notification, read pending reports first. In fixture subagent mode return proposed batches only and never write live state. The brief wins: submit or apply only when it names a fixture workspace and says to.
