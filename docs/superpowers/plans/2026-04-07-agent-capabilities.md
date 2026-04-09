# Agent Capabilities Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Display agent input/output capabilities across all frontend surfaces and validate input modalities on the backend to block incompatible attachments.

**Architecture:** Agent capabilities are computed from the associated model (not persisted). A new `agent.mapper.ts` derives `inputModalities`/`outputModalities` from the model. The backend validates attachments in `MessageService.generateStream()` before processing. A reusable `<ModalityBadges>` component displays capabilities across AgentConfigTab, AgentsDashboard, ChatInput, and WorkflowBuilder.

**Tech Stack:** TypeORM, NestJS, tRPC, Zod, React, CSS

---

## File Map

| Action | File | Responsibility |
|--------|------|----------------|
| Create | `src/server/modules/lilka/messages/domain/helpers/media-type-to-modality.ts` | Maps MIME type → modality string |
| Create | `src/server/modules/lilka/agents/domain/mappers/agent.mapper.ts` | Computes capabilities from model |
| Modify | `src/server/modules/lilka/agents/inbound/dtos/agent.dtos.ts` | +2 fields in AgentOutputSchema |
| Modify | `src/server/modules/lilka/agents/inbound/routers/agent.router.ts` | Apply mapper |
| Modify | `src/server/modules/lilka/messages/domain/services/message.service.ts` | +validateInputModalities() |
| Create | `src/client/lilka/components/atoms/ModalityBadges/ModalityBadges.tsx` | Reusable badges component |
| Create | `src/client/lilka/components/atoms/ModalityBadges/ModalityBadges.css` | Badge styles |
| Modify | `src/client/lilka/components/organisms/AgentDetail/AgentConfigTab.tsx` | +ModalityBadges |
| Modify | `src/client/lilka/components/organisms/AgentsDashboard/AgentsDashboard.tsx` | +ModalityBadges compact |
| Modify | `src/client/lilka/components/molecules/ChatInput/ChatInput.tsx` | +attachment restriction |
| Modify | `src/client/lilka/components/organisms/AgentDetail/AgentTestTab.tsx` | Pass inputModalities to ChatInput |
| Modify | `src/client/lilka/components/organisms/AgencyDetail/WorkflowBuilder/StepNode.tsx` | +ModalityBadges compact |

---

### Task 1: mediaTypeToModality Helper

**Files:**
- Create: `src/server/modules/lilka/messages/domain/helpers/media-type-to-modality.ts`
- Test: `test/lilka/unit/server/modules/messages/domain/helpers/media-type-to-modality.test.ts`

- [ ] **Step 1: Write the test**

```typescript
// test/lilka/unit/server/modules/messages/domain/helpers/media-type-to-modality.test.ts
import { describe, expect, it } from 'bun:test';
import { mediaTypeToModality } from '@/server/modules/lilka/messages/domain/helpers/media-type-to-modality';

describe('mediaTypeToModality', () => {
  it('returns image for image/* types', () => {
    expect(mediaTypeToModality('image/png')).toBe('image');
    expect(mediaTypeToModality('image/jpeg')).toBe('image');
    expect(mediaTypeToModality('image/webp')).toBe('image');
    expect(mediaTypeToModality('image/svg+xml')).toBe('image');
  });

  it('returns audio for audio/* types', () => {
    expect(mediaTypeToModality('audio/mpeg')).toBe('audio');
    expect(mediaTypeToModality('audio/wav')).toBe('audio');
  });

  it('returns video for video/* types', () => {
    expect(mediaTypeToModality('video/mp4')).toBe('video');
    expect(mediaTypeToModality('video/webm')).toBe('video');
  });

  it('returns null for text and application types', () => {
    expect(mediaTypeToModality('text/plain')).toBeNull();
    expect(mediaTypeToModality('text/markdown')).toBeNull();
    expect(mediaTypeToModality('application/json')).toBeNull();
    expect(mediaTypeToModality('application/pdf')).toBeNull();
    expect(mediaTypeToModality('application/octet-stream')).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test test/lilka/unit/server/modules/messages/domain/helpers/media-type-to-modality.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

```typescript
// src/server/modules/lilka/messages/domain/helpers/media-type-to-modality.ts
export function mediaTypeToModality(mediaType: string): string | null {
  if (mediaType.startsWith('image/')) return 'image';
  if (mediaType.startsWith('audio/')) return 'audio';
  if (mediaType.startsWith('video/')) return 'video';
  return null;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test test/lilka/unit/server/modules/messages/domain/helpers/media-type-to-modality.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/server/modules/lilka/messages/domain/helpers/media-type-to-modality.ts test/lilka/unit/server/modules/messages/domain/helpers/media-type-to-modality.test.ts
git commit -m "feat(messages): add mediaTypeToModality helper"
```

---

### Task 2: Input Validation in MessageService

**Files:**
- Modify: `src/server/modules/lilka/messages/domain/services/message.service.ts`
- Test: `test/lilka/unit/server/modules/messages/domain/services/message-validation.test.ts`

- [ ] **Step 1: Write the test**

```typescript
// test/lilka/unit/server/modules/messages/domain/services/message-validation.test.ts
import { describe, expect, it } from 'bun:test';
import { validateInputModalities } from '@/server/modules/lilka/messages/domain/services/message.service';
import type { ParsedUserPrompt } from '@/server/modules/lilka/messages/outbound/types/ai-settings.type';

describe('validateInputModalities', () => {
  it('passes when model supports the attachment modality', () => {
    const parts: ParsedUserPrompt[] = [
      { type: 'text', text: 'describe this image' },
      { type: 'file', mediaType: 'image/png', url: '/path/to/image.png' },
    ];
    const model = { inputModalities: ['text', 'image'] } as any;

    expect(() => validateInputModalities(parts, model)).not.toThrow();
  });

  it('throws when model does not support image input', () => {
    const parts: ParsedUserPrompt[] = [
      { type: 'text', text: 'describe this' },
      { type: 'file', mediaType: 'image/png', url: '/path/to/image.png' },
    ];
    const model = { inputModalities: ['text'] } as any;

    expect(() => validateInputModalities(parts, model)).toThrow(/image/);
  });

  it('throws when model does not support audio input', () => {
    const parts: ParsedUserPrompt[] = [
      { type: 'file', mediaType: 'audio/mpeg', url: '/path/to/audio.mp3' },
    ];
    const model = { inputModalities: ['text', 'image'] } as any;

    expect(() => validateInputModalities(parts, model)).toThrow(/audio/);
  });

  it('throws when model does not support video input', () => {
    const parts: ParsedUserPrompt[] = [
      { type: 'file', mediaType: 'video/mp4', url: '/path/to/video.mp4' },
    ];
    const model = { inputModalities: ['text'] } as any;

    expect(() => validateInputModalities(parts, model)).toThrow(/video/);
  });

  it('does not throw for text/document attachments regardless of model capabilities', () => {
    const parts: ParsedUserPrompt[] = [
      { type: 'file', mediaType: 'application/pdf', url: '/path/to/doc.pdf' },
      { type: 'file', mediaType: 'text/plain', url: '/path/to/file.txt' },
    ];
    const model = { inputModalities: ['text'] } as any;

    expect(() => validateInputModalities(parts, model)).not.toThrow();
  });

  it('does not throw when model has no inputModalities (null)', () => {
    const parts: ParsedUserPrompt[] = [
      { type: 'file', mediaType: 'image/png', url: '/path/to/image.png' },
    ];
    const model = { inputModalities: undefined } as any;

    expect(() => validateInputModalities(parts, model)).not.toThrow();
  });

  it('does not throw for text-only prompts', () => {
    const parts: ParsedUserPrompt[] = [
      { type: 'text', text: 'hello world' },
    ];
    const model = { inputModalities: ['text'] } as any;

    expect(() => validateInputModalities(parts, model)).not.toThrow();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test test/lilka/unit/server/modules/messages/domain/services/message-validation.test.ts`
Expected: FAIL — `validateInputModalities` is not a function / not exported

- [ ] **Step 3: Add validateInputModalities to MessageService**

Add this exported function at the bottom of `src/server/modules/lilka/messages/domain/services/message.service.ts` (outside the class, exported for testability):

```typescript
import { mediaTypeToModality } from '../helpers/media-type-to-modality';
```

Add the import at the top, then add this function after the class:

```typescript
export function validateInputModalities(
  parts: ParsedUserPrompt[],
  model: { inputModalities?: string[] },
): void {
  const inputModalities = model.inputModalities;
  if (!inputModalities) return;

  for (const part of parts) {
    if (part.type !== 'file') continue;
    const requiredModality = mediaTypeToModality(part.mediaType);
    if (requiredModality && !inputModalities.includes(requiredModality)) {
      throw new Error(
        `Este agente não suporta ${requiredModality} como input. Modalidades suportadas: ${inputModalities.join(', ')}`,
      );
    }
  }
}
```

Also add the call in `generateStream()`, after `parseUserPromptFilesParts` and before `getMessageHistory`:

```typescript
const parsedPrompt = this.messageMapper.parseUserPromptFilesParts(userPrompt);
validateInputModalities(parsedPrompt, this.getModelFromAgent(agent));
```

Note: move the `getModelFromAgent` call before the validation line so the model is available.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test test/lilka/unit/server/modules/messages/domain/services/message-validation.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/server/modules/lilka/messages/domain/services/message.service.ts test/lilka/unit/server/modules/messages/domain/services/message-validation.test.ts
git commit -m "feat(messages): validate input modalities before processing"
```

---

### Task 3: Agent Mapper

**Files:**
- Create: `src/server/modules/lilka/agents/domain/mappers/agent.mapper.ts`
- Test: `test/lilka/unit/server/modules/agents/domain/mappers/agent.mapper.test.ts`

- [ ] **Step 1: Write the test**

```typescript
// test/lilka/unit/server/modules/agents/domain/mappers/agent.mapper.test.ts
import { describe, expect, it } from 'bun:test';
import { toAgentDto, toAgentDtoList } from '@/server/modules/lilka/agents/domain/mappers/agent.mapper';

describe('toAgentDto', () => {
  it('derives inputModalities from model', () => {
    const entity = {
      id: 'agent-1',
      name: 'Test Agent',
      model: { inputModalities: ['text', 'image'], outputModalities: ['text'] },
    } as any;

    const dto = toAgentDto(entity);
    expect(dto.inputModalities).toEqual(['text', 'image']);
    expect(dto.outputModalities).toEqual(['text']);
  });

  it('returns null modalities when model has no capabilities', () => {
    const entity = {
      id: 'agent-1',
      name: 'Test Agent',
      model: { inputModalities: undefined, outputModalities: undefined },
    } as any;

    const dto = toAgentDto(entity);
    expect(dto.inputModalities).toBeNull();
    expect(dto.outputModalities).toBeNull();
  });

  it('returns null modalities when model is undefined', () => {
    const entity = {
      id: 'agent-1',
      name: 'Test Agent',
      model: undefined,
    } as any;

    const dto = toAgentDto(entity);
    expect(dto.inputModalities).toBeNull();
    expect(dto.outputModalities).toBeNull();
  });
});

describe('toAgentDtoList', () => {
  it('maps a list of entities', () => {
    const entities = [
      { id: 'a1', name: 'A1', model: { inputModalities: ['text'], outputModalities: ['text'] } },
      { id: 'a2', name: 'A2', model: undefined },
    ] as any[];

    const dtos = toAgentDtoList(entities);
    expect(dtos).toHaveLength(2);
    expect(dtos[0].inputModalities).toEqual(['text']);
    expect(dtos[1].inputModalities).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test test/lilka/unit/server/modules/agents/domain/mappers/agent.mapper.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

```typescript
// src/server/modules/lilka/agents/domain/mappers/agent.mapper.ts
import type { AgentEntity } from '../entities/agent.entity';

export function toAgentDto(entity: AgentEntity) {
  return {
    ...entity,
    inputModalities: entity.model?.inputModalities ?? null,
    outputModalities: entity.model?.outputModalities ?? null,
  };
}

export function toAgentDtoList(entities: AgentEntity[]) {
  return entities.map(toAgentDto);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test test/lilka/unit/server/modules/agents/domain/mappers/agent.mapper.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/server/modules/lilka/agents/domain/mappers/agent.mapper.ts test/lilka/unit/server/modules/agents/domain/mappers/agent.mapper.test.ts
git commit -m "feat(agents): add agent mapper with computed capabilities"
```

---

### Task 4: Agent DTO + Router Changes

**Files:**
- Modify: `src/server/modules/lilka/agents/inbound/dtos/agent.dtos.ts`
- Modify: `src/server/modules/lilka/agents/inbound/routers/agent.router.ts`

- [ ] **Step 1: Update AgentOutputSchema**

In `src/server/modules/lilka/agents/inbound/dtos/agent.dtos.ts`, add two fields to `AgentOutputSchema` after the `toolPermissions` field:

```typescript
inputModalities: z.array(z.string()).nullable().optional(),
outputModalities: z.array(z.string()).nullable().optional(),
```

- [ ] **Step 2: Update AgentRouter to use mapper**

Replace the full content of `src/server/modules/lilka/agents/inbound/routers/agent.router.ts`:

```typescript
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type CreateAgentInput,
  MutationCreateAgentInput,
  MutationCreateAgentOutput,
  MutationDeleteAgentInput,
  MutationDeleteAgentOutput,
  MutationUpdateAgentInput,
  MutationUpdateAgentOutput,
  QueryAgentByIdInput,
  QueryAgentByIdOutput,
  QueryAgentsOutput,
  type UpdateAgentInput,
} from '@/server/modules/lilka/agents/inbound/dtos/agent.dtos';
import { AgentService } from '../../domain/services/agent.service';
import { toAgentDto, toAgentDtoList } from '../../domain/mappers/agent.mapper';

@Router()
export class AgentRouter {
  constructor(private readonly agentService: AgentService) {}

  @Query({
    output: QueryAgentsOutput,
  })
  async queryAgents() {
    const agents = await this.agentService.queryAgents();
    return toAgentDtoList(agents);
  }

  @Query({
    input: QueryAgentByIdInput,
    output: QueryAgentByIdOutput,
  })
  async queryAgentById(
    @Input()
    id: string,
  ) {
    const agent = await this.agentService.queryAgentById(id);
    return agent ? toAgentDto(agent) : null;
  }

  @Mutation({
    input: MutationCreateAgentInput,
    output: MutationCreateAgentOutput,
  })
  async createAgent(
    @Input()
    data: CreateAgentInput,
  ) {
    const agent = await this.agentService.createAgent(data);
    return toAgentDto(agent);
  }

  @Mutation({
    input: MutationUpdateAgentInput,
    output: MutationUpdateAgentOutput,
  })
  async updateAgent(
    @Input()
    data: UpdateAgentInput,
  ) {
    const agent = await this.agentService.updateAgent(data);
    return agent ? toAgentDto(agent) : null;
  }

  @Mutation({
    input: MutationDeleteAgentInput,
    output: MutationDeleteAgentOutput,
  })
  deleteAgent(
    @Input()
    id: string,
  ) {
    return this.agentService.deleteAgent(id);
  }
}
```

- [ ] **Step 3: Run existing agent tests**

Run: `bun test test/lilka/unit/server/modules/agents/`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add src/server/modules/lilka/agents/inbound/dtos/agent.dtos.ts src/server/modules/lilka/agents/inbound/routers/agent.router.ts
git commit -m "feat(agents): expose computed capabilities via DTO and router"
```

---

### Task 5: ModalityBadges Component

**Files:**
- Create: `src/client/lilka/components/atoms/ModalityBadges/ModalityBadges.tsx`
- Create: `src/client/lilka/components/atoms/ModalityBadges/ModalityBadges.css`

- [ ] **Step 1: Write the CSS**

```css
/* src/client/lilka/components/atoms/ModalityBadges/ModalityBadges.css */
.modality-badges {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-1);
}

.modality-badges--compact {
  flex-direction: row;
  flex-wrap: wrap;
}

.modality-badges__row {
  display: flex;
  align-items: center;
  gap: var(--spacing-1);
}

.modality-badges__label {
  font-size: 10px;
  font-weight: 700;
  color: var(--on-surface-variant);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  min-width: 44px;
}

.modality-badge {
  font-size: 10px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 9999px;
  border: 1px solid var(--outline-variant);
  background: transparent;
  color: var(--on-surface-variant);
  text-transform: capitalize;
  white-space: nowrap;
}
```

- [ ] **Step 2: Write the component**

```tsx
// src/client/lilka/components/atoms/ModalityBadges/ModalityBadges.tsx
import type React from 'react';
import './ModalityBadges.css';

interface ModalityBadgesProps {
  inputModalities: string[] | null;
  outputModalities: string[] | null;
  compact?: boolean;
}

export const ModalityBadges: React.FC<ModalityBadgesProps> = ({
  inputModalities,
  outputModalities,
  compact = false,
}) => {
  const hasInput = inputModalities && inputModalities.length > 0;
  const hasOutput = outputModalities && outputModalities.length > 0;

  if (!hasInput && !hasOutput) return null;

  if (compact) {
    return (
      <div className="modality-badges modality-badges--compact">
        {inputModalities?.map((mod) => (
          <span key={mod} className="modality-badge">
            {mod}
          </span>
        ))}
      </div>
    );
  }

  return (
    <div className="modality-badges">
      {hasInput && (
        <div className="modality-badges__row">
          <span className="modality-badges__label">Input</span>
          {inputModalities.map((mod) => (
            <span key={`in-${mod}`} className="modality-badge">
              {mod}
            </span>
          ))}
        </div>
      )}
      {hasOutput && (
        <div className="modality-badges__row">
          <span className="modality-badges__label">Output</span>
          {outputModalities.map((mod) => (
            <span key={`out-${mod}`} className="modality-badge">
              {mod}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
```

- [ ] **Step 3: Commit**

```bash
git add src/client/lilka/components/atoms/ModalityBadges/ModalityBadges.tsx src/client/lilka/components/atoms/ModalityBadges/ModalityBadges.css
git commit -m "feat(ui): add reusable ModalityBadges component"
```

---

### Task 6: AgentConfigTab — Display Capabilities

**Files:**
- Modify: `src/client/lilka/components/organisms/AgentDetail/AgentConfigTab.tsx`

- [ ] **Step 1: Add ModalityBadges below ModelPicker**

Add import at top of file:

```typescript
import { ModalityBadges } from '../../atoms/ModalityBadges/ModalityBadges';
```

Add props to `AgentConfigTabProps`:

```typescript
inputModalities?: string[] | null;
outputModalities?: string[] | null;
```

Add to destructuring in component params:

```typescript
inputModalities,
outputModalities,
```

Add `<ModalityBadges>` after the `<div className="agent-info-badges">` block (after line 71), inside the same `agent-config-section`:

```tsx
<ModalityBadges inputModalities={inputModalities ?? null} outputModalities={outputModalities ?? null} />
```

- [ ] **Step 2: Commit**

```bash
git add src/client/lilka/components/organisms/AgentDetail/AgentConfigTab.tsx
git commit -m "feat(agents): show modality badges in AgentConfigTab"
```

---

### Task 7: AgentsDashboard — Compact Badges on Cards

**Files:**
- Modify: `src/client/lilka/components/organisms/AgentsDashboard/AgentsDashboard.tsx`

- [ ] **Step 1: Add ModalityBadges to agent cards**

Add import at top:

```typescript
import { ModalityBadges } from '../../atoms/ModalityBadges/ModalityBadges';
```

Update the `AgentWithModel` type to include modalities:

```typescript
type AgentWithModel = {
  model?: { name: string } | null;
  inputModalities?: string[] | null;
  outputModalities?: string[] | null;
};
```

Add `<ModalityBadges>` after the existing `agent-card-badges` div (after line 65), inside the Card:

```tsx
<ModalityBadges
  inputModalities={(agent as AgentWithModel).inputModalities ?? null}
  outputModalities={(agent as AgentWithModel).outputModalities ?? null}
  compact
/>
```

- [ ] **Step 2: Commit**

```bash
git add src/client/lilka/components/organisms/AgentsDashboard/AgentsDashboard.tsx
git commit -m "feat(agents): show compact modality badges on agent dashboard cards"
```

---

### Task 8: ChatInput — Attachment Restriction

**Files:**
- Modify: `src/client/lilka/components/molecules/ChatInput/ChatInput.tsx`
- Modify: `src/client/lilka/components/organisms/AgentDetail/AgentTestTab.tsx`

- [ ] **Step 1: Add inputModalities prop to ChatInput**

In `src/client/lilka/components/molecules/ChatInput/ChatInput.tsx`, add to `ChatInputProps`:

```typescript
inputModalities?: string[] | null;
```

Add to destructuring:

```typescript
inputModalities,
```

Compute whether attachments are allowed:

```typescript
const supportsNonTextInput = !inputModalities || inputModalities.some(
  (m) => m === 'image' || m === 'audio' || m === 'video',
);
```

In the JSX, conditionally render the send button area to include a file attach button (or disable it). Since the current ChatInput doesn't have an explicit attachment button (attachments are added via drag-drop or external), add a visual indicator. After the textarea, before the send button:

```tsx
{!supportsNonTextInput && attachments.length === 0 && (
  <span className="chat-input-text-only" title="Este agente só aceita texto como input">
    Somente texto
  </span>
)}
```

Add CSS to `ChatInput.css`:

```css
.chat-input-text-only {
  font-size: 10px;
  color: var(--on-surface-variant);
  opacity: 0.6;
  white-space: nowrap;
  padding: 0 var(--spacing-2);
  align-self: center;
}
```

- [ ] **Step 2: Pass inputModalities from AgentTestTab**

In `src/client/lilka/components/organisms/AgentDetail/AgentTestTab.tsx`, add `inputModalities` prop to `AgentTestTabProps`:

```typescript
interface AgentTestTabProps {
  test: AgentTestState;
  inputModalities?: string[] | null;
}
```

Add to destructuring and pass to ChatInput:

```tsx
export const AgentTestTab: React.FC<AgentTestTabProps> = ({ test, inputModalities }) => {
```

```tsx
<ChatInput
  value={input}
  onChange={setInput}
  onSend={handleSend}
  attachments={attachments}
  onRemoveAttachment={removeAttachment}
  disabled={isExecuting}
  placeholder="Digite uma mensagem para testar o agente..."
  inputModalities={inputModalities}
/>
```

- [ ] **Step 3: Commit**

```bash
git add src/client/lilka/components/molecules/ChatInput/ChatInput.tsx src/client/lilka/components/molecules/ChatInput/ChatInput.css src/client/lilka/components/organisms/AgentDetail/AgentTestTab.tsx
git commit -m "feat(chat): show text-only indicator when agent lacks non-text input support"
```

---

### Task 9: WorkflowBuilder StepNode — Compact Badges

**Files:**
- Modify: `src/client/lilka/components/organisms/AgencyDetail/WorkflowBuilder/StepNode.tsx`

- [ ] **Step 1: Add ModalityBadges to step nodes**

Add import at top:

```typescript
import { ModalityBadges } from '../../../atoms/ModalityBadges/ModalityBadges';
```

Add optional props to `StepNodeProps`:

```typescript
agentInputModalities?: string[] | null;
agentOutputModalities?: string[] | null;
```

Add to destructuring:

```typescript
agentInputModalities,
agentOutputModalities,
```

In the non-selected, non-overlay rendering section (around line 208), after the existing `step-node__badges` div, add:

```tsx
{agentInputModalities && (
  <ModalityBadges
    inputModalities={agentInputModalities}
    outputModalities={agentOutputModalities ?? null}
    compact
  />
)}
```

- [ ] **Step 2: Commit**

```bash
git add src/client/lilka/components/organisms/AgencyDetail/WorkflowBuilder/StepNode.tsx
git commit -m "feat(workflow): show compact modality badges on step nodes"
```

---

### Task 10: Run Full Test Suite and Verify

- [ ] **Step 1: Run all message-related tests**

Run: `bun test test/lilka/unit/server/modules/messages/`
Expected: All tests PASS

- [ ] **Step 2: Run all agent-related tests**

Run: `bun test test/lilka/unit/server/modules/agents/`
Expected: All tests PASS

- [ ] **Step 3: Run full model + provider tests to check no regressions**

Run: `bun test test/lilka/unit/server/modules/models/ test/lilka/unit/server/modules/providers/`
Expected: All tests PASS

- [ ] **Step 4: Final commit if any fixes were needed**

```bash
git add -A
git commit -m "fix(agents): address test feedback from agent capabilities integration"
```
