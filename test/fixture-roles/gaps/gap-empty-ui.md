# COVERAGE 7.8: the empty-workspace page (gap run)

COVERAGE row 7.8 reads: "No fake data and no fake CTA … the empty-workspace page is not checked yet". This run checks it.

## Setup

- Workspace: `bin/org init --workspace /tmp/claude-1000/s/604217136707/scratchpad/roles/gap/ws-empty`. It has
  revision 0 and no nodes, bets, deliverables or entries.
- Served with `bin/org serve --port 4424`, using the dist/ build from 12:05:46. App.tsx was last modified at 12:00:45,
  so the build is current.
- Headless Chrome: playwright-core loaded the way `product-updates/bin/shot.mjs` loads it (createRequire from that
  file), with `executablePath: /usr/bin/google-chrome` and clipboard permissions granted.
- Scripts: `/tmp/claude-1000/s/604217136707/scratchpad/roles/gap/scripts/empty-ui.mjs` and `filter.mjs`.
- Screenshot: `/tmp/claude-1000/s/604217136707/scratchpad/ui-shots/08-empty.png`.

## Result: PASS

DOM text (`document.body.innerText`), verbatim:

```
Organizer
last update 12:16:41 PM
rev 0
0 pending
Master plan

No tree yet. Start one tree-manager session, paste this prompt, then paste your rant.

Copy tree-manager seed prompt
Bets
Active
Closed
All

No bets yet.
```

| Check | Result |
|---|---|
| Invented content or fake bets and nodes | none: 0 `.node-btn`, 0 outline items, 0 bet items, 0 tables, 0 links; `GET /state` is empty at revision 0 |
| Buttons | 4: "Copy tree-manager seed prompt", "Active", "Closed", "All". All of them work |
| Copy button | the clipboard changed from a sentinel to the seed prompt, and a "Copied" label appeared |
| Filter buttons | the `on` class moves Active -> Closed -> All -> Active; each filter shows "No bets yet." ("Active" changes nothing on the first click because it is already selected) |
| Other controls (inputs, selects, tabs) | none |
| Console errors | none |
| Seed prompt path | `Workspace: /tmp/claude-1000/s/604217136707/scratchpad/roles/gap/ws-empty`, string-equal to `realpath` of the workspace; no `<workspace>` placeholder |

Copied seed prompt:

```
You are the organizer tree-manager (seed). Workspace: /tmp/claude-1000/s/604217136707/scratchpad/roles/gap/ws-empty
First run: /org-attach tree-manager
Read state: cd /tmp/claude-1000/s/604217136707/scratchpad/roles/gap/ws-empty && bin/org read (or read /tmp/claude-1000/s/604217136707/scratchpad/roles/gap/ws-empty/.organizer/workspace.json, field "state"). Never edit that file.
Write: bin/org apply <batch.json> (expectedRevision required; ack each report you reconcile). Pending reports: bin/org pending.
Load skills: seed-master-tree, write-problem-node, reconcile-tree, verify-node, narrate-tree.
Task: the user will paste a long rant. Propose the whole master tree and its story with seed-master-tree and write-problem-node, read it back, and apply only the accepted version. Keep unknowns unknown.
```

## Finding: the prompt's commands fail for a workspace outside the repo

This follows from a documented assumption: CONTRACTS.md line 88 says "the workspace is normally the organizer repo
itself", and prompts use `cd <workspace> && bin/org …`. For any `org init --workspace <dir>` workspace, the copied
prompt's commands fail. That covers the "Read state" line, and the `Write`/`Pending` lines (`bin/org apply`,
`bin/org pending`) too.

Repro:
- `cd /tmp/claude-1000/s/604217136707/scratchpad/roles/gap/ws-empty && bin/org read` gives
  `no such file or directory: bin/org` (exit 127). `org` is not on PATH.
- `cd <same> && /home/ubuntu/code/org-prototype/product-updates/agent/projects/organizer-v3/bin/org read` gives the
  state JSON (exit 0).

Suggested fix: have `renderStartPrompt` (src/core/select.ts, about line 671) emit the absolute path of `bin/org`.
Workspace resolution starts from the cwd, so `cd <ws> && <abs>/bin/org …` works.
