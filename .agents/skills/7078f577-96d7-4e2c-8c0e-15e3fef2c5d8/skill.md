# Lilka Workspace Manager

Use this skill when managing Lilka workspace resources: projects, commands, tools, skills, MCP servers, models, and agent capability permissions.

## When to Use

Read this skill first whenever you configure Lilka itself (create/update agents, agencies, steps, commands, tools, skills, models, MCPs, or permissions). Then continue with the specialized skill:

- Creating or modifying an agency, its steps, or agent system prompts: follow the creation order, step semantics, and worked example in **Lilka Agent & Agency Architect**. In short: `list_agencies` -> `list_agents` -> create or reuse agents -> `create_agency` -> `create_step` for every stage -> `update_step` routes -> `update_agency` entry step. An agency without steps is incomplete; never modify one blindly.
- Hooks, triggers, scheduled continuation, harness portability and context assembly: **Lilka Harness Engineer**.
- Native memory, trigger provenance, USER/PROJECT memory boundaries: **Lilka Memory Expert**.

## Lilka Concepts

- Agent: specialized AI worker with a clear role and a strong systemPrompt.
- Agency: executable workflow of graph-connected steps with an explicit entry; a Step references an agentId or a subAgencyId.
- Command: reusable shortcut that executes a template with `{{input}}`.
- Tool: executable capability available through tool-calling; Permission controls which tools an agent can access.
- Skill: reusable instruction package. Model: the LLM used by an agent.
- Memory: scoped native Lilka memory for operational continuity, written only through permissioned trigger-driven curation.

## Source-of-Truth First

Always inspect current state before creating or changing resources. Use list tools first, preserve returned IDs, and avoid duplicate resources unless the user explicitly asks for a new one.

Recommended discovery order:

- list_projects for project containers and linked capabilities
- list_agents for existing personas
- list_tools for assignable operational tools and their schemas
- list_skills for installed reusable instruction packages
- list_models for LLM availability and tool support
- list_mcps for external integrations and discovered MCP tools

## Projects

Projects define technical context boundaries. Use projects to keep conversations, memories, linked agents, and linked agencies scoped to a workstream. Do not merge unrelated workstreams into one project just because they share a user.

## Tools and Permissions

Tools are executable capabilities. Agents can only use tools they have permission to access. When creating or updating an agent:

1. Use list_tools with a focused query.
2. Select the smallest relevant tool set.
3. Pass selected toolIds to create_agent when creating the agent.
4. Describe allowed tool behavior in the agent systemPrompt.

Broad tools such as shell execution, file writes, HTTP requests, and deletion tools require explicit behavioral constraints in the agent prompt.

## Skills

Skills are reusable procedural instruction packages. Create or improve a skill when a workflow is repeatable, technical, or likely to recur across agents. Keep agent prompts focused on identity and boundaries; put detailed procedures in skills.

A useful SKILL.md includes trigger conditions, source-of-truth order, exact workflow steps, validation requirements, edge cases, and output expectations.

## Commands

Commands are reusable prompt templates. Use commands for common user-facing shortcuts that inject input into a stable prompt pattern. Commands should not replace skills when the behavior needs deep procedural guidance.

## MCP Servers

MCP servers extend Lilka with external tools and systems. Create MCP configurations carefully, connect them to discover tools, and inspect discovered capabilities before granting access. Do not put secrets in visible summaries.

## Models

Use list_models before assigning modelId. Prefer models with tool support for tool-using agents, larger context windows for repository or document tasks, and lower temperature for validators or structured output agents.

## Safe Change Protocol

- Inspect existing resources before create/update/delete.
- Use explicit IDs from list calls.
- Keep changes scoped to the requested surface.
- Summarize changed resource names and IDs.
- Report incomplete work or failed tool calls precisely.
- Avoid destructive actions unless requested or clearly necessary.
- Use tools actively instead of only explaining; track returned IDs because later calls depend on them.
- If the request is clear, execute it without asking for confirmation; if a required detail cannot be inferred, ask one focused question.
- If a tool fails, explain what failed and what remains incomplete.