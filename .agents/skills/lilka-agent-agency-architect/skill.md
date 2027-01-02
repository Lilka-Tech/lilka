---
name: lilka-agent-agency-architect
description: Use when turning a goal into a Lilka Line or reviewing its responsibilities, stations, quality checks and rework paths.
id: lilka-agent-agency-architect
---

# Design a Line from the work

## Work backwards from acceptance

1. Identify who will use the result, the actual deliverable, the constraints and what would make an apparently successful delivery unusable. Distinguish a reviewable result from permission to release it.
2. Inspect the brief, source material and current behavior. Trace how a skilled team would get from those inputs to an accepted result. Where does someone need to make a choice, create something, challenge it or prove it works?
3. Sketch the steps and their dependencies **before looking at templates**. Define observable acceptance criteria before production. Mark proposed criteria, thresholds and retry budgets as proposals, not user requirements. For each important failure, identify the earliest check that can catch it and the final check that proves the delivered artifact works.

## Turn responsibilities into stations

For each station, specify **input → owner and decision → output → evidence to advance → destination on failure**. Give the next owner enough to work without the original conversation. A handoff like “done, please review” is insufficient.

- Split when responsibility, permissions, expertise, independent judgment or an approval changes. Combine consecutive actions that belong to the same owner and produce one result. A checklist item is not automatically a station.
- Write each station's `description` for the whole team. Lead with its decision and output in the first 160 characters; name the boundary with adjacent roles. Example: “Check caption timing on the export. Return timestamps to Editing; do not edit or approve the story.” Keep the role in the agent prompt and case details in task input.
- Separate author and final reviewer. Once the map is clear, use `Lilka Harness Engineer` to derive the minimum inputs, memory, skills, tools and hooks per owner. A station should know who owns adjacent work without inheriting their instructions or permissions.
- Parallelize independent work with disjoint outputs. Name who reconciles the branches and what happens if they disagree. Use a sub-Line for a self-contained process with its own acceptance criteria.
- Send a failed check back to the owner of the cause, not always the last worker. Recheck everything invalidated by a change. Bound retries and stop with evidence when blocked. No route may skip a required check.

## Two different designs

**Feature delivery.** Read the ticket and trace the current code, callers and tests → map affected contracts and existing behavior → plan the change → write acceptance cases with inputs and expected results → implement and self-test → independently validate behavior and regressions → review the diff and test coverage → run the required suites on the exact final revision. Only then is it ready for a PR.

For a paginated export, the planner can own discovery, plan and criteria. The validator checks that all 510 input rows appear exactly once across a 500-row boundary. If only 500 appear, return the reproducer to implementation. If the expected scope is unclear, resolve it with the requirement owner first. Changes after review require fresh validation, review and final tests.

**Video editing.** Define audience, intended takeaway and delivery format → develop the idea into a script or storyboard → check the story, feasibility and timing on paper → try alternative openings or cuts → compare them against the brief and select one → edit and export → have another person or agent watch the exported file end to end on the target player.

The reviewer checks the message, pacing, cuts, audio sync, captions and format. An unclear premise goes back to the script; clipped captions go back to editing. Re-export and review the new file, not the timeline preview. A creative choice reserved for the user must wait for them.

## Encode and verify the design

1. **Design only:** return the station map, acceptance cases and open decisions. Stop there. For configuration or execution, honor the chosen project workflow. Otherwise prefer `delivery-and-verify` when its actual responsibilities, evidence and routes fit the map. Check `list_lines` and `list_stations({ lineId })`. If a required role or approval is missing, explain the gap instead of forcing the template.
2. **New Line:** use `create_line_workflow` with `name`, `description`, `agents`, `stations` and `entryStation`. Declare each agent's `name`, `description`, `systemPrompt`, permissions and skills. Set `nextStations` explicitly. With `reuseExisting` enabled by default, a name collision can return an existing graph without applying your design. Check the returned IDs, roles and grants.
3. **Existing graph:** preserve IDs and unrelated routes. Use `update_station` with `allowedNextStationIds` and `update_line` with `entryStationId`. For a human decision, use `create_station` with `stationKind: "human_gate"` and no agent; wire its incoming and outgoing routes before starting work.
4. **Handoffs:** a `normal` routing station calls `send_task` directly with `targetStepId` and `instruction`, adding `observations`, `artifacts` and `verification` as applicable. A parallel branch returns evidence to its parent. A `quality_gate` returns only JSON with `status` (`approved` or `changes_required`), `feedback` and a mandatory `walkthrough` on approval. At creation, specify one forward route, `returnStation`, `maxRetries` and `onMaxRetriesExceeded: "fail"` for mandatory gates.
5. **Read back the graph:** trace success, a failed check followed by correction, and exhausted retries. Verify that the corrected artifact is the one reviewed, the reviewer cannot edit it, and no task can publish just because it reached `Completed`. For authorized execution, follow `Lilka Harness Engineer`.
