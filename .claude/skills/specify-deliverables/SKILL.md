---
name: specify-deliverables
description: Turn an explored bet into a Linear initiative, an empty results sheet and one Linear project with real tickets per deliverable.
---

## Specify
When exploration shows how the deliverables let real users run the experiment, give every row a one-liner (`title`) of what it must give the experiment and keep it `exploring`. Write a row's specification, acceptance checks and flow-to-node mapping when enough is known; unresolved rows stay exploring.

## Tickets
After the user agrees (projects and initiatives cannot be deleted), make one initiative per bet with `save_initiative`, an explore project for prototype tickets and one project per specified deliverable with `save_project {name, addTeams:["DRE"], addInitiatives:[<initiative>]}`, and each ticket with `save_issue {team:"DRE", project, title}`. Copy every id and URL from the tool results, never invent one, and list a project's tickets with `list_issues {project}` before adding more.

## Readiness
A row is `implementing` only with its `linearProject` and at least one ticket, and then its work is just doing each ticket; propose `ready` only with readiness evidence that is an artifact, review, run or observation, never ticket status or a work report. Point out the smallest blocker, especially missing participants.

## Communicate
Before the bet leaves explore, publish its empty results sheet as a private Claude artifact with the claude-artifacts `publish_version` tool (who, task, one blank row per protocol question and metric, bugs, wow moments, CTA response; no values) and keep the `https://claude.ai/artifact/…` URL it returns. Submit the links as a `plan_patch` (`patch`: `linearInitiative`, `exploreProject`, `exploreTickets`, `resultsSheetUrl`; `deliverables`: full rows with `title`, `linearProject`, `tickets`, `status`), never direct tree edits.

## Examples
Read [the worked example](../../../examples/08-specify-deliverables.md) when this task matches; field shapes are in [types.ts](../../../src/core/types.ts) and commands in [CONTRACTS.md](../../../docs/CONTRACTS.md).
