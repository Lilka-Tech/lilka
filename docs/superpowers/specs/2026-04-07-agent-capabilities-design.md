# Agent Capabilities — Display & Input Validation

## Summary

Display agent input/output capabilities (derived from the agent's model) across all frontend surfaces where agents appear, and validate input modalities on the backend to block incompatible attachments before processing.

## Motivation

With model capabilities now stored (from the Model Capabilities feature), agents inherit these capabilities through their model association. Users need to see what an agent can accept/produce, and the system should prevent sending incompatible inputs (e.g., images to a text-only model) rather than failing with cryptic model errors.

## Architecture

### Approach: Computed capabilities via DTO + defense in depth

Agent capabilities are **not persisted** — they are computed from the associated model at query time via a new `agent.mapper.ts`. The `AgentDto` gains `inputModalities` and `outputModalities` fields. The backend validates input modalities in `MessageService.generateStream()` before processing. The frontend restricts attachment options and displays capability badges everywhere agents appear.

**Zero schema changes** — capabilities are derived from `agent.model.inputModalities` / `agent.model.outputModalities` which already exist in the database from the Model Capabilities feature.

## Backend Changes

### 1. Input Validation in MessageService

**File:** `src/server/modules/lilka/messages/domain/services/message.service.ts`

In `generateStream()`, after `parseUserPromptFilesParts()` and before `saveUserPrompt()`:

```typescript
const parsedPrompt = this.messageMapper.parseUserPromptFilesParts(userPrompt);
this.validateInputModalities(parsedPrompt, agent.model); // NEW — throws if incompatible
```

**Validation logic:**
- For each `file` part in the parsed prompt, derive the required modality from its MIME type (`image/*` → `image`, `audio/*` → `audio`, `video/*` → `video`)
- If the model's `inputModalities` does not include the required modality, throw an error
- Text/code/document attachments are not blocked (they map to `text` which all models support)
- If model has no `inputModalities` data (null), skip validation (don't block)
- Error message: `"Este agente não suporta {modality} como input. Modalidades suportadas: {list}"`
- User message is NOT saved (error occurs before persistence)

### 2. Helper: mediaTypeToModality

**File:** `src/server/modules/lilka/messages/domain/helpers/media-type-to-modality.ts`

```typescript
export function mediaTypeToModality(mediaType: string): string | null {
  if (mediaType.startsWith('image/')) return 'image';
  if (mediaType.startsWith('audio/')) return 'audio';
  if (mediaType.startsWith('video/')) return 'video';
  return null;
}
```

### 3. Agent Mapper (NEW)

**File:** `src/server/modules/lilka/agents/domain/mappers/agent.mapper.ts`

```typescript
export function toAgentDto(entity: AgentEntity) {
  return {
    ...entity,
    inputModalities: entity.model?.inputModalities ?? null,
    outputModalities: entity.model?.outputModalities ?? null,
  };
}
```

The router applies `toAgentDto` to all query/mutation returns.

### 4. Agent DTO Changes

**File:** `src/server/modules/lilka/agents/inbound/dtos/agent.dtos.ts`

Add to `AgentOutputSchema`:

```typescript
inputModalities: z.array(z.string()).nullable().optional(),
outputModalities: z.array(z.string()).nullable().optional(),
```

### 5. Agent Router Changes

**File:** `src/server/modules/lilka/agents/inbound/routers/agent.router.ts`

Import and apply `toAgentDto` / `toAgentDtoList` in query/mutation handlers.

## Frontend Changes

### 1. ModalityBadges Component (NEW)

**File:** `src/client/lilka/components/atoms/ModalityBadges/ModalityBadges.tsx`

Reusable component that renders capability badges:

```typescript
interface ModalityBadgesProps {
  inputModalities: string[] | null;
  outputModalities: string[] | null;
  compact?: boolean;
}
```

- **Full mode** (default): Two rows — `Input: [text] [image]` and `Output: [text]`
- **Compact mode**: Single row of input modalities only — `[text] [image]`
- Non-interactive badges (informational only)
- Capitalize labels, pill-shaped, subtle colors

### 2. Usage Points

| Component | File | Mode | Details |
|-----------|------|------|---------|
| AgentConfigTab | `AgentDetail/AgentConfigTab.tsx` | Full | Below the ModelPicker, shows input + output |
| ChatInput | `ChatInput/ChatInput.tsx` | — | Restricts attachment button based on inputModalities |
| WorkflowBuilder step nodes | `WorkflowBuilder/` | Compact | Inside step cards |
| AgentDashboard cards | `AgencyDashboard/AgencyDashboard.tsx` | Compact | On agent cards |

### 3. ChatInput Attachment Restriction

The `ChatInput` component receives `inputModalities` from the agent and:

1. **Hides attachment button** if agent only supports `["text"]` or has no modalities
2. **Filters accepted file types** in file picker via `accept` attribute — maps `inputModalities` to MIME patterns (e.g., `image` → `image/*`)
3. **Shows tooltip** on disabled attachment button: "Este agente só aceita texto como input"

### 4. Data Flow

```
AgentRouter.queryAgents() → toAgentDto() → { ...agent, inputModalities, outputModalities }
                                                    ↓
Frontend receives AgentDto with capabilities
                                                    ↓
├── AgentConfigTab renders <ModalityBadges full />
├── ChatInput restricts attachments by inputModalities
├── WorkflowBuilder renders <ModalityBadges compact />
└── AgentDashboard renders <ModalityBadges compact />
```

## Files Affected

| Layer | File | Change |
|-------|------|--------|
| Helper | `messages/domain/helpers/media-type-to-modality.ts` | New |
| Validation | `messages/domain/services/message.service.ts` | +validateInputModalities() |
| Mapper | `agents/domain/mappers/agent.mapper.ts` | New |
| DTO | `agents/inbound/dtos/agent.dtos.ts` | +2 fields |
| Router | `agents/inbound/routers/agent.router.ts` | Apply mapper |
| Component | `atoms/ModalityBadges/ModalityBadges.tsx + .css` | New |
| Component | `AgentDetail/AgentConfigTab.tsx` | +ModalityBadges |
| Component | `ChatInput/ChatInput.tsx` | +attachment restriction |
| Component | `WorkflowBuilder/` step nodes | +ModalityBadges |
| Component | `AgencyDashboard/AgencyDashboard.tsx` | +ModalityBadges |

## Out of Scope

- Output modality validation (model generates what it supports, no blocking needed)
- Changes to AgentEntity (zero schema migration)
- Sub-agency capability aggregation in workflows
- Cron/periodic re-sync of capabilities
