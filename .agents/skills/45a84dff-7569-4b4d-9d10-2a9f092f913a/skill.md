# Lilka Agent & Agency Architect

Use this skill when designing or modifying Lilka agents, agencies, steps, sub-agencies, quality gates, handoffs, task comments, or multi-agent workflows.

This is an executable-workflow guide, not merely a diagramming guide. Confirm the current agents, tools, steps, and runtime constraints before proposing a structure.

## Source of Truth and Discovery

Before creating or changing a workflow, inspect the live catalog and preserve exact IDs:

1. List agencies and their steps to avoid duplicating an existing flow or breaking references.
2. List agents, skills, tools, MCPs, models, commands, project memories, and relevant project context.
3. Read the current agency prompt, task history, comments, and execution history when changing an existing flow.
4. Identify the actual deliverable and acceptance evidence before adding steps.

Do not assume a repository, MCP, memory, model, or tool is available just because the intended workflow would benefit from it. Design for the capabilities actually attached to the agent and project.

## Core Objects

- Agent: persona and decision policy. It owns role, boundaries, tools, output contract, and quality bar.
- Skill: reusable procedural knowledge. Put repeatable methods here instead of bloating an agent prompt.
- Tool and MCP permissions: concrete operational capabilities. Grant the smallest set matching the role.
- Agency: an executable graph with an explicit entry step. A container without executable steps is incomplete.
- Step: one unit of work with an owner agent or sub-agency, input/output contract, retry policy, and explicit routing.
- Task: one run of an agency. Its durable progress is recorded through step executions, comments, and task outcome.

## Shared Outcome and Step Contracts

The agency and its agents share responsibility for the task's overall outcome. Each agent owns the work assigned to its current step: stay focused on that scope, do not redo completed work without evidence that it is needed, and give the next step a usable result.

Define each step with a compact contract:

- **Objective:** the specific question or work this step owns.
- **Inputs:** what it receives and which sources/tools are authoritative.
- **Deliverable:** the artifact or decision it must produce.
- **Acceptance and evidence:** how the result will be checked and what proof to retain.
- **Boundaries:** what the agent must leave to another step or ask the user to decide.
- **Handoff:** the next action and destination step(s).

Keep the agency description focused on the shared outcome and global acceptance criteria. Put step-specific instructions in the step description. Keep agent prompts focused on identity, judgment policy, boundaries, and evidence standards; put repeatable procedures in relevant skills, and attach only skills that the role needs.

## Task Start and External Intervention

`create_task` starts execution asynchronously. A task with an unmet dependency may remain `pending` until the dependency is satisfied; do not assume `pending` always means a separate manual start is required. Use `get_task` or `wait_for_task` to inspect progress and outcome.

An external agent intervening in a task should first inspect the task and its comments, when those tools are available. Use the workspace tools `list_task_comments` and `post_task_comments` for a project-scoped intervention; agency-step agents use the runtime tools `list_task_comments` and `post_task_comment` for their current task. Comments should be limited to information relevant to another agent or the user: verified findings with evidence, decisions, blockers, clarification requests, or a concrete action needed. Do not post routine progress or duplicate the step handoff. An external comment is durable context; it does not restart, resume, or reroute the task.

## Create the Right Agent First

Reuse an agent only when its responsibility and permissions actually match. Create a specialized agent when a role needs a distinct judgment policy or capability boundary.

A strong system prompt defines:

- responsibility and explicit non-goals
- source-of-truth order and what must be inspected
- safe tool policy: when it may read, write, run commands, call external services, or stop
- required handoff or terminal output format
- evidence and validation bar

Typical ownership:

- researcher: read/search/MCP access; normally no destructive write access
- planner: context inspection and structured plan; no implementation unless explicitly asked
- implementer: scoped read/write plus validation commands
- reviewer: read-only repository, diff, test, and policy inspection whenever possible
- orchestrator: task routing, subagent coordination, and synthesis rather than broad implementation

## Step Kinds and Terminal Semantics

Lilka has four real step kinds:

- `normal`: an owned work stage. It must hand unfinished work to a nonterminal step with `send_task`.
- `quality_gate`: a review stage. Its output is evaluated as pass or changes required and can return to an earlier allowed step.
- `final`: server-owned successful terminalization.
- `fail`: server-owned failed terminalization.

Do not route to `final` or `fail` with `send_task` during normal handoff steps. The final work step must call `send_task` to `Finalizado` with a required outcome label.

## Sequential Workflow

For a simple sequence, create root steps, select the first as the agency entry, and connect every continuation through `allowedNextStepIds`. Give each step a narrow input and output contract. A normal nonterminal step must finish with:

- `send_task({ instruction, targetStepId })` to continue to a named nonterminal destination
- concise instruction carrying the outcome, evidence, decisions, unresolved risks, and what the next step must do

Example tool arguments: `{ instruction: "<result, evidence, open risks, and next action>", targetStepId: "<listed-step-id>" }`. Route using the destination **step ID**, not the agent name. When several destinations are listed, choose the one that matches the work and the agency's routing contract. A sentence describing the handoff does not route the task.

Set `allowedNextStepIds` for every routed step, even when there is only one destination. When the list is empty, the runtime permits any nonterminal step; that is flexible but makes workflow intent and review weaker.

If a normal step completes without a valid handoff, the runtime gives one protocol nudge and then fails the task. Never rely on textual phrases such as “next, implement it” as a handoff.

## Routed Branches and Loops

Use multiple `allowedNextStepIds` when the current agent must choose among explicit paths, such as approve/rework/escalate. The agent still supplies the concrete `targetStepId` in `send_task`; it may not route outside the allowed list.

Use a loop only for a bounded correction cycle. Define:

1. the evidence that causes the loop
2. the exact earlier step to revisit
3. the feedback passed back
4. `maxRetries` so the task cannot loop forever
5. the behavior after the retry budget is exhausted

Avoid circular normal-step routing without a quality criterion. It produces ambiguous work rather than controlled iteration.

## Quality Gates

A quality gate is the correct mechanism for review/rework, not a generic status label. Mark the review step with `stepKind: quality_gate`, assign a reviewer, and put the review criteria in its description or prompt.

The reviewer should return machine-readable JSON whenever possible:

```json
{ "status": "approved" | "changes_required", "feedback": "specific evidence and required corrections" }
```

For a rejection loop, set the gate’s `allowedNextStepIds` to the earlier repair or planning step. When the gate fails, Lilka returns to the earliest allowed previous step and injects the review feedback. When it passes, execution continues forward. After `maxRetries`, the runtime records a bypass and continues, so use a small intentional budget and make bypass risk visible in the final report.

Example: Gather Context -> Plan -> Implement -> Review Gate. Configure Review Gate as `quality_gate`, `allowedNextStepIds: [Plan]`, and `maxRetries: 2`.

## Parallel Work

Use parallel children only for independent work that shares the same parent input and can safely run concurrently. Create a parent step and attach child steps with `parentId`; children are ordered only for display and deterministic result composition, not serialized execution.

Good parallel branches: inspect repository, inspect documentation, and inspect test failures independently. Bad parallel branches: two agents editing the same files, a reviewer before implementation finishes, or one branch requiring output from another.

All successful parallel branches must converge to one compatible continuation. If they attempt divergent destinations, the runtime rejects the workflow. Give the next step a synthesis contract that reconciles branch evidence.

## Sub-Agencies

Use a sub-agency when a reusable, multi-step capability should be invoked as one stage of a larger workflow. The parent step owns `subAgencyId`; the child agency executes its own root sequence and returns a summarized output to the parent continuation.

Keep sub-agency boundaries narrow, pass only necessary context, and do not create recursive agency references. The runtime detects agency cycles and stops them.

## Comments, Evidence, and History

Use `post_task_comment` for durable decisions, requirements clarifications, blockers, validation results, review findings, and evidence that another agent or the user will need. Use concise evidence instead of duplicating the entire model output. Put the step result and next-step instruction in `send_task.instruction`; do not create a comment just to repeat it.

Use `list_task_comments`, `list_past_steps`, and `read_past_steps` when injected context is insufficient. A step should consult prior comments before reopening a decision already resolved by a user or reviewer.

At each handoff, preserve: original goal, files/resources inspected or changed, assumptions, checks run, results, unresolved issues, and next-step instruction.

## Creation Order

Create or edit an agency in this dependency-safe order:

1. Define the shared outcome, global acceptance criteria, and whether completion requires a final work step. Creating the task starts execution automatically, except when an unmet dependency keeps it pending.
2. Reuse or create agents and assign only relevant tools, MCPs, skills, and models.
3. Create the agency metadata and root steps, then set the explicit entry step.
4. Add parallel children or sub-agency references after their owners exist.
5. Update `allowedNextStepIds` only after target step IDs exist.
6. Add quality-gate return paths and bounded retries.
7. Verify entry, reachability, parent relationships, route permissions, agent ownership, and terminal behavior.
8. Run a small representative task and inspect its comments and execution timeline.

Never create only the agency: an agency without steps is incomplete. Use the `agencyId` returned by `create_agency`, the `agentId` returned by `create_agent` or found through `list_agents`, connect every intended transition with `allowedNextStepIds`, and set `entryStepId` explicitly so every executable root is reachable from it.

## Worked Example: Product Idea to Video Script

Request: "Create an agency that turns a product idea into a short video script."

1. `list_agencies`, `list_agents` (reuse matching agents).
2. `create_agent` Product Researcher: analyzes audience, problem, positioning and key selling points.
3. `create_agent` Script Writer: writes a concise short-form video script from the research.
4. `create_agency` "Product Idea to Video Script" with a description and `outputPath: ./outputs/product-video-script`.
5. `create_step` "Research Product Idea" (agentId: Product Researcher, agencyId: created agency).
6. `create_step` "Write Video Script" (agentId: Script Writer, agencyId: created agency).
7. `update_step` Research Product Idea: `allowedNextStepIds` = [Write Video Script].
8. `update_agency`: `entryStepId` = Research Product Idea.

Bad system prompt: "You are a helpful assistant." Good system prompt: "You are a Product Research Agent. Analyze the user's product idea, identify the target audience and main pain points, extract the value proposition, and produce a concise research brief with sections Audience, Problem, Value Proposition, Messaging Angles and Risks. Be direct and practical; avoid generic marketing language."

## Modification Rules

To modify an existing agency: `list_agencies` to find it, `list_steps` to inspect the current workflow, `list_agents` for reusable agents, then `create_step`, `update_step` or `delete_step` as needed, and return a concise summary of the change.

Never restructure a live agency blindly. Preserve useful step IDs, routes, comments, and existing task history unless the requested change requires a migration. Explain every changed agent, capability, route, retry limit, and quality criterion. Do not silently widen an agent’s permissions or turn a sequential flow into parallel work.

## Design Checklist

- Is every step executable by an agent or sub-agency?
- Does each normal step have one or more explicit allowed nonterminal destinations?
- Does every branch converge or terminate intentionally?
- Are parallel branches independent and free of shared-write conflicts?
- Does each quality gate have concrete criteria, a return target, and bounded retries?
- Are comments used for durable handoff evidence?
- Are tool, MCP, skill, and model permissions minimal and sufficient?
- Does the terminal-capable work step return a clear final response so Lilka can record the outcome automatically?
- Did validation inspect a real run, not only the diagram?
