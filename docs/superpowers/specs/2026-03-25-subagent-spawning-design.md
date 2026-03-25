# Subagent Spawning — Design Spec

## Overview

Allow LLM agents to spawn ad-hoc subagents and subagent teams as tools during execution. Subagents are ephemeral — defined on-the-fly by the LLM with a custom system prompt, inheriting model and tool permissions from the parent agent. Teams follow a 3-level hierarchy: Principal → Leader → Workers.

## Requirements

- **spawn_subagent**: Tool that starts a new LLM conversation with an ad-hoc subagent
- **spawn_subagent_team**: Tool that creates a leader subagent who orchestrates N worker subagents
- Subagents inherit model and tool permissions from parent
- Full streaming visibility across all levels (principal, leader, workers)
- No new database entities — subagents are ephemeral in-memory constructs
- Recursive composition: leader can spawn workers via `spawn_subagent`

## Architecture

### Tool Parameters

#### spawn_subagent
```typescript
{
  prompt: string;          // Task for the subagent
  systemPrompt?: string;   // Role/personality (default: 'You are a helpful assistant.')
}
```

#### spawn_subagent_team
```typescript
{
  objective: string;              // Overall team objective
  suggestedTasks: string[];       // Suggested subtask breakdown
  leaderSystemPrompt?: string;    // Custom leader system prompt
}
```

### SubagentStreamEvent

Tagged stream chunks that identify which level/agent produced them:

```typescript
interface SubagentStreamEvent {
  subagentId: string;                  // Ephemeral UUID
  depth: number;                       // 0=principal, 1=leader/subagent, 2=worker
  role: string;                        // Label or system prompt summary
  chunk: TextStreamPart<ToolSet>;      // Original Vercel AI SDK chunk
}
```

### SubagentExecutor Service

Injectable NestJS service responsible for:

1. **Creating virtual agents** — in-memory objects compatible with AgentEntity interface (system prompt, inherited model, inherited toolPermissions)
2. **Executing conversations** — calls `MessageService.generateStream()` with ephemeral conversationId
3. **Streaming results** — returns AsyncGenerator that yields chunks in real-time
4. **Recording executions** — persists to ExecutionEntity with type `'subagent'`

#### Virtual Agent (in-memory, not persisted)
```typescript
{
  id: randomUUID(),
  name: `subagent-${uuid}`,
  systemPrompt: args.systemPrompt || 'You are a helpful assistant.',
  model: parentAgent.model,
  toolPermissions: parentAgent.toolPermissions,
}
```

#### executeSubagent flow
```
tool.execute(args)
  → SubagentExecutor.executeSubagentStream({ prompt, systemPrompt, parentAgent, depth })
    → Create virtual agent (inherit model + toolPermissions)
    → Generate ephemeral conversationId
    → Call messageService.generateStream(virtualAgent, { userPrompt, conversationId })
    → Yield each chunk tagged with { subagentId, depth, role }
    → Return accumulated text
```

#### executeTeam flow
```
tool.execute(args)
  → SubagentExecutor.executeTeam({ objective, suggestedTasks, parentAgent, depth })
    → Create virtual LEADER agent with:
        - Orchestration system prompt (instructions to divide work)
        - Access to spawn_subagent tool (recursion)
        - Context: objective + suggestedTasks in prompt
    → Execute leader via same mechanism
    → Leader naturally calls spawn_subagent N times
    → Return leader's final output (the summarization)
```

### AiAdapter Integration — Interceptor Pattern

The AI SDK blocks on `tool.execute()` before continuing the stream. To achieve real-time streaming from subagents, we **intercept** tool calls instead of using auto-execution:

1. Register `spawn_subagent` / `spawn_subagent_team` **without** `execute` (schema-only)
2. In the `fullStream` loop, when a `tool-call` chunk arrives for these tools:
   - Execute manually via `SubagentExecutor.executeSubagentStream()`
   - Yield subagent chunks in real-time
   - Append tool-call + tool-result messages
   - Start new `streamText()` round with updated messages
3. Normal tools continue using auto-execution as before

#### Tool injection
```
buildTools(agent, depth):
  // Normal tools from registry
  for permission in agent.toolPermissions:
    tools[name] = registry.get(name)  // with execute

  // Subagent tools (schema-only, no execute)
  if agent has subagent permission AND depth < maxDepth:
    tools['spawn_subagent'] = tool({ description, inputSchema })        // no execute
    tools['spawn_subagent_team'] = tool({ description, inputSchema })   // no execute
```

#### Updated generateStream signature
```typescript
async *generateStream({
  agent, settings, message, model,
  depth?: number,  // default 0
}): AsyncGenerator<SubagentStreamEvent | TextStreamPart<ToolSet>, string>
```

### Depth & Recursion Limits

| Depth | Who | Has spawn_subagent? | Has spawn_subagent_team? |
|-------|-----|---------------------|--------------------------|
| 0 | Principal agent | Yes | Yes |
| 1 | Subagent / Team leader | Yes (if leader) | No |
| 2 | Worker | No | No |
| 3+ | Blocked | — | — |

Default `maxDepth: 3`. Team leaders get `spawn_subagent` but NOT `spawn_subagent_team` (no nested teams). Workers get no subagent tools.

### Leader System Prompt

```
You are a team leader responsible for completing a complex objective by delegating work to subagents.

## Objective
{objective}

## Suggested Tasks (you may adjust, split, or reorganize these)
{suggestedTasks enumerated}

## Instructions
1. Analyze the objective and suggested tasks
2. Decide execution strategy: parallel, sequential, or mixed
3. Use spawn_subagent to delegate each task with clear instructions
4. After all subagents complete, synthesize results into a cohesive final answer
5. Return ONLY the final synthesized result

{leaderSystemPrompt if provided}
```

### Client Streaming Protocol

New event types added to the stream:

```typescript
| { type: 'subagent-start'; subagentId: string; depth: number; role: string }
| { type: 'subagent-text-delta'; subagentId: string; depth: number; delta: string }
| { type: 'subagent-tool-call'; subagentId: string; depth: number; name: string; args: unknown }
| { type: 'subagent-done'; subagentId: string; depth: number; result: string }
```

### Client UI (useAgentChat)

- New state: `Map<subagentId, { depth, role, text, status }>`
- Subagent chunks update the map
- Rendered as collapsible blocks within the assistant message, indented by depth

### Permissions

`spawn_subagent` and `spawn_subagent_team` are registered as internal tools in `ToolEntity` (source: `'internal'`). Agents get access via `AgentToolPermissionEntity` like any other tool. The AiAdapter detects these special tools and builds them dynamically (schema-only, intercepted execution).

### Persistence

- **Conversations**: Ephemeral conversationId per subagent. Messages saved automatically by MessageService.
- **Executions**: New `type: 'subagent'` in ExecutionEntity enum. Persisted after each subagent completes.
- **No new entities**: Virtual agents are in-memory only.

### Execution Type Extension

```typescript
type: 'agency' | 'step' | 'command' | 'raw' | 'subagent'
```

## Files to Create/Modify

### New Files
- `src/server/modules/tools/outbound/ports/tools/subagent.tools.ts` — Tool definitions (schema-only)
- `src/server/modules/tools/domain/services/subagent-executor.service.ts` — SubagentExecutor service
- `src/server/modules/messages/outbound/types/subagent.type.ts` — SubagentStreamEvent type

### Modified Files
- `src/server/modules/messages/outbound/adapters/ai.adapter.ts` — Interceptor loop, depth param, subagent tool injection
- `src/server/modules/messages/outbound/types/ai-settings.type.ts` — Extended MessageStreamEvent
- `src/server/modules/tools/outbound/ports/tool.registry.ts` — Register subagent tools
- `src/server/modules/tools/outbound/seed/tool.seed.ts` — Seed subagent tools in DB
- `src/server/modules/execution/domain/entities/execution.entity.ts` — Add 'subagent' type
- `src/server/modules/agents/domain/services/agent.service.ts` — Pass depth, handle SubagentStreamEvent
- `src/server/modules/agents/inbound/routers/agent.router.ts` — Transform SubagentStreamEvent for client
- `src/client/utils/stream.ts` — Parse subagent stream events
- `src/client/hooks/useAgentChat.ts` — Subagent state management
- `src/client/components/molecules/ChatMessage/ChatMessage.tsx` — Render subagent blocks
