# Quality Gate Step Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a quality-gate step type that evaluates output against user-defined criteria and loops back to a previous step on failure.

**Architecture:** Extends the existing step system by adding `isQualityGate`, `returnToStepId`, and `maxRetries` fields to `StepEntity`. The `StepExecutionService` is refactored from a `for` loop to a `while` loop to support backward jumps. A verdict parser extracts structured JSON from the evaluator agent's response.

**Tech Stack:** TypeScript, NestJS, TypeORM, tRPC, Zod, React, Bun test runner

**Spec:** `docs/superpowers/specs/2026-03-29-quality-gate-step-design.md`

---

## File Map

### New files

| File | Responsibility |
|------|---------------|
| `src/server/modules/steps/domain/services/quality-gate-verdict.parser.ts` | Parse agent response into `{ passed, feedback }` verdict |
| `test/unit/server/modules/steps/domain/services/quality-gate-verdict.parser.test.ts` | Tests for verdict parser |
| `test/unit/server/modules/steps/domain/services/step-execution-quality-gate.test.ts` | Tests for quality-gate execution flow |
| `test/unit/client/components/organisms/AgencyDetail/WorkflowBuilder/workflow-step-data.test.ts` | Tests for StepData quality-gate fields |

### Modified files

| File | Change |
|------|--------|
| `src/shared/stream-events.ts` | Add `QualityGateResultEvent` type to `AppExecutionStreamChunk` |
| `src/server/modules/steps/domain/entities/step.entity.ts` | Add 3 columns + `returnToStep` relation |
| `src/server/modules/steps/domain/repositories/step.repository.ts` | Add `returnToStepId` to create/update, load relation |
| `src/server/modules/steps/domain/mappers/step.mapper.ts` | Map new fields in `toStepDto` |
| `src/server/modules/steps/inbound/dtos/step.dtos.ts` | Add fields to schemas |
| `src/server/modules/steps/domain/services/step.service.ts` | Add quality-gate validations |
| `src/server/modules/steps/domain/services/step-execution.service.ts` | WHILE loop, retry logic, verdict integration |
| `src/server/modules/tasks/domain/services/task-progress-chunk.mapper.ts` | Map `quality-gate-result` |
| `src/server/modules/tasks/inbound/dtos/task.dtos.ts` | Add `quality-gate-result` to enum |
| `src/client/components/organisms/AgencyDetail/WorkflowBuilder/workflow-step-data.ts` | Add QA fields to `StepData` |
| `src/client/components/organisms/AgencyDetail/WorkflowBuilder/StepNode.tsx` | Quality-gate visual |
| `src/client/components/organisms/AgencyDetail/WorkflowBuilder/StepEditPanel.tsx` | QA toggle, return-to dropdown |
| `src/client/components/organisms/AgencyDetail/WorkflowBuilder/StepNode.css` | Quality-gate styles |
| `src/client/utils/stream.ts` | Route `quality-gate-result` events to `onStreamEvent` callback |

---

## Task 1: Shared types — QualityGateResultEvent

**Files:**
- Modify: `src/shared/stream-events.ts:49-63`
- Modify: `src/server/modules/tasks/inbound/dtos/task.dtos.ts:65-74`
- Modify: `src/server/modules/tasks/domain/services/task-progress-chunk.mapper.ts:1-37`

- [ ] **Step 1: Add QualityGateResultEvent type to shared stream events**

In `src/shared/stream-events.ts`, add after `StepContextEvent` (line 61):

```typescript
export type QualityGateResultEvent = {
  type: 'quality-gate-result';
  stepId: string;
  passed: boolean;
  feedback: string;
  attempt: number;
  maxRetries: number;
  returnToStepId?: string;
};
```

Update the `AppExecutionStreamChunk` union (line 63) to include it:

```typescript
export type AppExecutionStreamChunk = AppStreamEvent | SharedSubagentStreamEvent | StepContextEvent | QualityGateResultEvent;
```

- [ ] **Step 2: Add quality-gate-result to TaskProgressChunkSchema**

In `src/server/modules/tasks/inbound/dtos/task.dtos.ts`, update the `type` enum on line 69:

```typescript
type: z.enum(['text-delta', 'reasoning', 'tool-call', 'tool-result', 'step-start', 'step-done', 'quality-gate-result', 'error']),
```

Add new optional fields to `TaskProgressChunkSchema`:

```typescript
passed: z.boolean().optional(),
feedback: z.string().optional(),
attempt: z.number().optional(),
maxRetries: z.number().optional(),
returnToStepId: z.string().optional(),
```

- [ ] **Step 3: Add quality-gate-result case to task progress chunk mapper**

In `src/server/modules/tasks/domain/services/task-progress-chunk.mapper.ts`, add before the `default` case:

```typescript
case 'quality-gate-result':
  return {
    taskId,
    type: 'quality-gate-result',
    stepId: chunk.stepId,
    passed: chunk.passed,
    feedback: chunk.feedback,
    attempt: chunk.attempt,
    maxRetries: chunk.maxRetries,
    returnToStepId: chunk.returnToStepId,
  };
```

- [ ] **Step 4: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors related to the new types.

- [ ] **Step 5: Commit**

```bash
git add src/shared/stream-events.ts src/server/modules/tasks/inbound/dtos/task.dtos.ts src/server/modules/tasks/domain/services/task-progress-chunk.mapper.ts
git commit -m "feat(steps): add QualityGateResultEvent shared type and task progress mapping"
```

---

## Task 2: StepEntity — add quality-gate columns

**Files:**
- Modify: `src/server/modules/steps/domain/entities/step.entity.ts`

- [ ] **Step 1: Add columns and relation to StepEntity**

Add these after the `numberOfReexecutions` column (line 44):

```typescript
@Column({ default: false })
isQualityGate!: boolean;

@Column({ type: 'uuid', nullable: true })
returnToStepId?: string;

@ManyToOne(() => StepEntity, { nullable: true, onDelete: 'RESTRICT' })
@JoinColumn({ name: 'returnToStepId' })
returnToStep?: Relation<StepEntity>;

@Column({ default: 3 })
maxRetries!: number;
```

Note: `onDelete: 'RESTRICT'` prevents deleting a step that is a quality-gate's return target.

- [ ] **Step 2: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors.

- [ ] **Step 3: Commit**

```bash
git add src/server/modules/steps/domain/entities/step.entity.ts
git commit -m "feat(steps): add isQualityGate, returnToStepId, maxRetries to StepEntity"
```

---

## Task 3: DTOs and mapper — expose quality-gate fields

**Files:**
- Modify: `src/server/modules/steps/inbound/dtos/step.dtos.ts:1-72`
- Modify: `src/server/modules/steps/domain/mappers/step.mapper.ts:1-21`
- Modify: `src/server/modules/steps/domain/repositories/step.repository.ts:6-15,60-66`

- [ ] **Step 1: Add fields to CreateStepSchema and UpdateStepSchema**

In `src/server/modules/steps/inbound/dtos/step.dtos.ts`:

Add to `CreateStepSchema` (after line 11):

```typescript
isQualityGate: z.boolean().optional(),
returnToStepId: z.uuid().optional(),
maxRetries: z.number().int().min(1).max(10).optional(),
```

Add to `UpdateStepSchema` (after line 21):

```typescript
isQualityGate: z.boolean().optional(),
returnToStepId: z.uuid().nullable().optional(),
maxRetries: z.number().int().min(1).max(10).optional(),
```

Add to `StepOutputSchema` (after line 37):

```typescript
isQualityGate: z.boolean().optional(),
returnToStepId: z.string().nullable().optional(),
maxRetries: z.number().optional(),
```

- [ ] **Step 2: Update StepRepository interfaces and queries**

In `src/server/modules/steps/domain/repositories/step.repository.ts`:

Add to `StepCreateData` interface (after line 14):

```typescript
isQualityGate?: boolean;
returnToStepId?: string;
maxRetries?: number;
```

Add to `StepUpdateData` interface (after line 27):

```typescript
isQualityGate?: boolean;
returnToStepId?: string | null;
maxRetries?: number;
```

In `create` method (line 69), add to the `repository.create` call:

```typescript
isQualityGate: data.isQualityGate,
returnToStepId: data.returnToStepId,
maxRetries: data.maxRetries,
```

In `findSequenceByAgency` (line 63), add `'returnToStep'` to the relations array. Also add to `findAll` (line 39), `findById` (line 49), and `findByAgency` (line 56) relations arrays.

- [ ] **Step 3: Update StepService interfaces**

In `src/server/modules/steps/domain/services/step.service.ts`:

Add to `StepCreateData` interface (after line 18):

```typescript
isQualityGate?: boolean;
returnToStepId?: string;
maxRetries?: number;
```

Add to `StepUpdateData` interface (after line 28):

```typescript
isQualityGate?: boolean;
returnToStepId?: string | null;
maxRetries?: number;
```

- [ ] **Step 4: Update mapper to include new fields**

In `src/server/modules/steps/domain/mappers/step.mapper.ts`, add after `parentId` (line 13):

```typescript
isQualityGate: entity.isQualityGate ?? false,
returnToStepId: entity.returnToStepId ?? null,
maxRetries: entity.maxRetries ?? 3,
```

- [ ] **Step 5: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No errors.

- [ ] **Step 6: Commit**

```bash
git add src/server/modules/steps/inbound/dtos/step.dtos.ts src/server/modules/steps/domain/repositories/step.repository.ts src/server/modules/steps/domain/services/step.service.ts src/server/modules/steps/domain/mappers/step.mapper.ts
git commit -m "feat(steps): expose quality-gate fields in DTOs, repository, and mapper"
```

---

## Task 4: Quality-gate validations in StepService

**Files:**
- Modify: `src/server/modules/steps/domain/services/step.service.ts:52-62`

- [ ] **Step 1: Write failing tests for quality-gate validations**

Create/update test file. Tests should cover:

```typescript
// test/unit/server/modules/steps/domain/services/step.service.test.ts (or add to existing)

// 1. createStep with isQualityGate=true but no returnToStepId → throws
// 2. createStep with isQualityGate=true but no agentId → throws
// 3. createStep with returnToStepId pointing to a step with higher order → throws
// 4. createStep with returnToStepId pointing to a parallel child → throws
// 5. updateStep reorder that breaks a quality-gate invariant → throws
// 6. deleteStep on a step that is a returnToStepId target → throws (or clear error)
// 7. createStep with valid quality-gate config → succeeds
```

Example test:

```typescript
import { describe, expect, it } from 'bun:test';
import { StepService } from '@/server/modules/steps/domain/services/step.service';

describe('StepService quality-gate validations', () => {
  const mockRepo = {
    findById: async (id: string) => {
      if (id === 'step-1') return { id: 'step-1', order: 0, agencyId: 'agency-1', parentId: null };
      if (id === 'step-3') return { id: 'step-3', order: 2, agencyId: 'agency-1', parentId: null };
      if (id === 'parallel-child') return { id: 'parallel-child', order: 0, agencyId: 'agency-1', parentId: 'step-1' };
      return null;
    },
    create: async (data: any) => ({ id: 'new-step', ...data }),
    findAll: async () => ({ data: [], total: 0 }),
    findByAgency: async () => [],
    update: async (data: any) => data,
    delete: async () => ({ affected: 1 }),
  } as any;

  const service = new StepService(mockRepo, {} as any);

  it('rejects quality-gate without returnToStepId', async () => {
    await expect(
      service.createStep({
        agencyId: 'agency-1',
        name: 'QA Gate',
        isQualityGate: true,
        agentId: 'agent-1',
        order: 2,
      }),
    ).rejects.toThrow('returnToStepId');
  });

  it('rejects quality-gate without agentId', async () => {
    await expect(
      service.createStep({
        agencyId: 'agency-1',
        name: 'QA Gate',
        isQualityGate: true,
        returnToStepId: 'step-1',
        order: 2,
      }),
    ).rejects.toThrow('agentId');
  });

  it('rejects returnToStepId pointing to a parallel child', async () => {
    await expect(
      service.createStep({
        agencyId: 'agency-1',
        name: 'QA Gate',
        isQualityGate: true,
        agentId: 'agent-1',
        returnToStepId: 'parallel-child',
        order: 2,
      }),
    ).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun --config=test/bunfig.toml test test/unit/server/modules/steps/domain/services/step.service.test.ts`
Expected: FAIL — no validation logic yet.

- [ ] **Step 3: Implement quality-gate validations in StepService**

In `src/server/modules/steps/domain/services/step.service.ts`, add a private validation method and call it from `createStep` and `updateStep`:

```typescript
private async validateQualityGate(data: StepCreateData | StepUpdateData): Promise<void> {
  const isQualityGate = 'isQualityGate' in data ? data.isQualityGate : false;
  if (!isQualityGate) return;

  if (!data.agentId) {
    throw new Error('Quality gate steps require an agentId');
  }

  const returnToStepId = 'returnToStepId' in data ? data.returnToStepId : undefined;
  if (!returnToStepId) {
    throw new Error('Quality gate steps require a returnToStepId');
  }

  const targetStep = await this.stepRepository.findById(returnToStepId);
  if (!targetStep) {
    throw new Error(`returnToStepId "${returnToStepId}" not found`);
  }

  if (targetStep.parentId) {
    throw new Error('returnToStepId cannot point to a parallel child step');
  }

  // For updates without order, fetch the current step's order from DB
  let currentOrder = 'order' in data ? data.order : undefined;
  if (currentOrder === undefined && 'id' in data) {
    const existingStep = await this.stepRepository.findById((data as StepUpdateData).id);
    currentOrder = existingStep?.order;
  }

  if (currentOrder !== undefined && targetStep.order >= currentOrder) {
    throw new Error('returnToStepId must point to a step with lower order than the quality gate');
  }
}
```

Call `await this.validateQualityGate(data)` at the start of `createStep` and `updateStep`.

Also add reorder validation. In `updateStep`, after the quality-gate validation, when `order` is being changed:

```typescript
// In updateStep, after validateQualityGate:
if (data.order !== undefined) {
  await this.validateReorderDoesNotBreakQualityGates(data.id, data.order);
}
```

```typescript
private async validateReorderDoesNotBreakQualityGates(stepId: string, newOrder: number): Promise<void> {
  const step = await this.stepRepository.findById(stepId);
  if (!step) return;

  // Get all steps in the same agency to check quality-gate invariants
  const agencySteps = await this.stepRepository.findByAgency(step.agencyId);

  // Check if any quality-gate points to this step as returnToStepId
  const dependentGates = agencySteps.filter(
    (s) => s.isQualityGate && s.returnToStepId === stepId,
  );
  for (const gate of dependentGates) {
    if (newOrder >= gate.order) {
      throw new Error(
        `Cannot reorder step "${step.name}" to position ${newOrder}: quality gate "${gate.name}" requires it to be before position ${gate.order}`,
      );
    }
  }

  // Check if this step IS a quality-gate being moved
  if (step.isQualityGate && step.returnToStepId) {
    const target = agencySteps.find((s) => s.id === step.returnToStepId);
    if (target && target.order >= newOrder) {
      throw new Error(
        `Cannot reorder quality gate "${step.name}" to position ${newOrder}: its return target "${target.name}" must have a lower order`,
      );
    }
  }
}
```

Also wrap `deleteStep` to catch RESTRICT errors:

```typescript
async deleteStep(id: string): Promise<DeleteResult> {
  try {
    return await this.stepRepository.delete(id);
  } catch (error: any) {
    if (error?.code === '23503' || error?.message?.includes('RESTRICT')) {
      const step = await this.stepRepository.findById(id);
      throw new Error(
        `Cannot delete step "${step?.name ?? id}": it is the return target of a quality gate. Remove the quality gate configuration first.`,
      );
    }
    throw error;
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun --config=test/bunfig.toml test test/unit/server/modules/steps/domain/services/step.service.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/server/modules/steps/domain/services/step.service.ts test/unit/server/modules/steps/domain/services/step.service.test.ts
git commit -m "feat(steps): add quality-gate validation rules to StepService"
```

---

## Task 5: Verdict parser

**Files:**
- Create: `src/server/modules/steps/domain/services/quality-gate-verdict.parser.ts`
- Create: `test/unit/server/modules/steps/domain/services/quality-gate-verdict.parser.test.ts`

- [ ] **Step 1: Write failing tests for verdict parser**

```typescript
import { describe, expect, it } from 'bun:test';
import { parseQualityVerdict } from '@/server/modules/steps/domain/services/quality-gate-verdict.parser';

describe('parseQualityVerdict', () => {
  it('parses valid JSON with passed=true', () => {
    const result = parseQualityVerdict('{"passed": true, "feedback": "All good"}');
    expect(result).toEqual({ passed: true, feedback: 'All good' });
  });

  it('parses valid JSON with passed=false', () => {
    const result = parseQualityVerdict('{"passed": false, "feedback": "Missing section 3"}');
    expect(result).toEqual({ passed: false, feedback: 'Missing section 3' });
  });

  it('extracts JSON from markdown code fence', () => {
    const input = '```json\n{"passed": true, "feedback": "Looks great"}\n```';
    const result = parseQualityVerdict(input);
    expect(result).toEqual({ passed: true, feedback: 'Looks great' });
  });

  it('extracts JSON embedded in surrounding text', () => {
    const input = 'Here is my evaluation:\n{"passed": false, "feedback": "Too short"}\nEnd.';
    const result = parseQualityVerdict(input);
    expect(result).toEqual({ passed: false, feedback: 'Too short' });
  });

  it('returns failure verdict when JSON parse fails', () => {
    const result = parseQualityVerdict('This is not JSON at all');
    expect(result.passed).toBe(false);
    expect(result.feedback).toContain('parse');
  });

  it('returns failure verdict when passed field is missing', () => {
    const result = parseQualityVerdict('{"feedback": "no passed field"}');
    expect(result.passed).toBe(false);
  });

  it('returns failure verdict when feedback is empty', () => {
    const result = parseQualityVerdict('{"passed": true, "feedback": ""}');
    expect(result.passed).toBe(false);
    expect(result.feedback).toContain('empty');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun --config=test/bunfig.toml test test/unit/server/modules/steps/domain/services/quality-gate-verdict.parser.test.ts`
Expected: FAIL — file doesn't exist yet.

- [ ] **Step 3: Implement verdict parser**

Create `src/server/modules/steps/domain/services/quality-gate-verdict.parser.ts`:

```typescript
export interface QualityGateVerdict {
  passed: boolean;
  feedback: string;
}

export function parseQualityVerdict(agentOutput: string): QualityGateVerdict {
  const jsonString = extractJson(agentOutput);
  if (!jsonString) {
    return { passed: false, feedback: 'Failed to parse quality gate response: no JSON found in agent output' };
  }

  try {
    const parsed = JSON.parse(jsonString);

    if (typeof parsed.passed !== 'boolean') {
      return { passed: false, feedback: 'Failed to parse quality gate response: "passed" field must be a boolean' };
    }

    if (typeof parsed.feedback !== 'string' || parsed.feedback.trim() === '') {
      return { passed: false, feedback: 'Failed to parse quality gate response: "feedback" field must be a non-empty string' };
    }

    return { passed: parsed.passed, feedback: parsed.feedback };
  } catch {
    return { passed: false, feedback: 'Failed to parse quality gate response: invalid JSON' };
  }
}

function extractJson(text: string): string | null {
  // Try markdown code fence first
  const fenceMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  if (fenceMatch) return fenceMatch[1].trim();

  // Try to find a JSON object in the text
  const jsonMatch = text.match(/\{[\s\S]*"passed"[\s\S]*"feedback"[\s\S]*\}/);
  if (jsonMatch) return jsonMatch[0];

  // Try the whole string as JSON
  if (text.trim().startsWith('{')) return text.trim();

  return null;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun --config=test/bunfig.toml test test/unit/server/modules/steps/domain/services/quality-gate-verdict.parser.test.ts`
Expected: PASS (all 7 tests)

- [ ] **Step 5: Commit**

```bash
git add src/server/modules/steps/domain/services/quality-gate-verdict.parser.ts test/unit/server/modules/steps/domain/services/quality-gate-verdict.parser.test.ts
git commit -m "feat(steps): add quality gate verdict parser with tests"
```

---

## Task 6: StepExecutionService — quality-gate execution loop

**Files:**
- Modify: `src/server/modules/steps/domain/services/step-execution.service.ts:1-119`
- Create: `test/unit/server/modules/steps/domain/services/step-execution-quality-gate.test.ts`

This is the core change. The `executeStepSequence` method changes from `for` to `while` to support backward jumps.

- [ ] **Step 1: Write failing tests for quality-gate execution**

```typescript
import { describe, expect, it } from 'bun:test';
import { StepExecutionService } from '@/server/modules/steps/domain/services/step-execution.service';
import { collectGeneratorResult } from '../../../../../../utils/collect-generator-result';

function createMockService(steps: any[], agentResponses: Map<string, string[]>) {
  const callCounts = new Map<string, number>();
  const persistedExecutions: any[] = [];

  const service = new StepExecutionService(
    {
      findSequenceByAgency: async () => steps,
    } as any,
    {
      generateStream: async function* (_agent: any, opts: any) {
        const stepId = steps.find((s: any) =>
          s.agent && opts.userPrompt.includes(s.description || ''),
        )?.id || 'unknown';
        const count = callCounts.get(stepId) || 0;
        callCounts.set(stepId, count + 1);
        const responses = agentResponses.get(stepId) || ['default output'];
        const output = responses[Math.min(count, responses.length - 1)];
        yield { type: 'text-delta', textDelta: output } as any;
        return output;
      },
    } as any,
    {
      publishStepStart: () => {},
      publishStepDone: () => {},
      persistStepExecution: async (step: any, input: string, output: string) => {
        persistedExecutions.push({ stepId: step.id, input, output });
      },
    } as any,
  );

  return { service, callCounts, persistedExecutions };
}

describe('StepExecutionService quality-gate', () => {
  it('passes through when quality gate verdict is passed=true', async () => {
    const steps = [
      { id: 'step-1', description: 'Write content', agent: { id: 'a1' }, parallelChildren: [], isQualityGate: false },
      { id: 'gate-1', description: 'Check quality', agent: { id: 'a2' }, parallelChildren: [], isQualityGate: true, returnToStepId: 'step-1', maxRetries: 3 },
    ];
    const responses = new Map([
      ['step-1', ['good content']],
      ['gate-1', ['{"passed": true, "feedback": "All criteria met"}']],
    ]);

    const { service } = createMockService(steps, responses);
    const { result } = await collectGeneratorResult(
      service.executeStepSequence('agency-1', 'initial input'),
    );

    // On pass, the evaluated content (input to gate) flows forward, not the verdict
    expect(result).toBe('good content');
  });

  it('retries on quality gate failure and passes on second attempt', async () => {
    const steps = [
      { id: 'step-1', description: 'Write', agent: { id: 'a1' }, parallelChildren: [], isQualityGate: false },
      { id: 'gate-1', description: 'Check', agent: { id: 'a2' }, parallelChildren: [], isQualityGate: true, returnToStepId: 'step-1', maxRetries: 3 },
    ];
    const responses = new Map([
      ['step-1', ['bad content', 'improved content']],
      ['gate-1', [
        '{"passed": false, "feedback": "Missing introduction"}',
        '{"passed": true, "feedback": "All good now"}',
      ]],
    ]);

    const { service, callCounts } = createMockService(steps, responses);
    const { result } = await collectGeneratorResult(
      service.executeStepSequence('agency-1', 'initial input'),
    );

    expect(result).toBe('improved content');
    expect(callCounts.get('step-1')).toBe(2);
    expect(callCounts.get('gate-1')).toBe(2);
  });

  it('fails task when max retries exceeded', async () => {
    const steps = [
      { id: 'step-1', description: 'Write', agent: { id: 'a1' }, parallelChildren: [], isQualityGate: false },
      { id: 'gate-1', description: 'Check', agent: { id: 'a2' }, parallelChildren: [], isQualityGate: true, returnToStepId: 'step-1', maxRetries: 2 },
    ];
    const responses = new Map([
      ['step-1', ['bad']],
      ['gate-1', ['{"passed": false, "feedback": "Still bad"}']],
    ]);

    const { service } = createMockService(steps, responses);

    await expect(
      collectGeneratorResult(service.executeStepSequence('agency-1', 'input')),
    ).rejects.toThrow(/max/i);
  });

  it('emits quality-gate-result events', async () => {
    const steps = [
      { id: 'step-1', description: 'Write', agent: { id: 'a1' }, parallelChildren: [], isQualityGate: false },
      { id: 'gate-1', description: 'Check', agent: { id: 'a2' }, parallelChildren: [], isQualityGate: true, returnToStepId: 'step-1', maxRetries: 3 },
    ];
    const responses = new Map([
      ['step-1', ['content']],
      ['gate-1', ['{"passed": true, "feedback": "Good"}']],
    ]);

    const { service } = createMockService(steps, responses);
    const { chunks } = await collectGeneratorResult(
      service.executeStepSequence('agency-1', 'input'),
    );

    const gateEvents = chunks.filter((c: any) => c.type === 'quality-gate-result');
    expect(gateEvents).toHaveLength(1);
    expect(gateEvents[0]).toMatchObject({
      type: 'quality-gate-result',
      stepId: 'gate-1',
      passed: true,
    });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun --config=test/bunfig.toml test test/unit/server/modules/steps/domain/services/step-execution-quality-gate.test.ts`
Expected: FAIL — no quality-gate logic yet.

- [ ] **Step 3: Refactor executeStepSequence to WHILE loop with quality-gate support**

Replace the `executeStepSequence` method in `src/server/modules/steps/domain/services/step-execution.service.ts`:

```typescript
import { parseQualityVerdict } from './quality-gate-verdict.parser';
import type { QualityGateResultEvent } from '@/shared/stream-events';

// Update ExecutionChunk type to include QualityGateResultEvent
type ExecutionChunk = TextStreamPart<ToolSet> | SubagentStreamEvent | StepContextEvent | QualityGateResultEvent;

async *executeStepSequence(
  agencyId: string,
  initialInput: string,
  options?: { taskId?: string },
): AsyncGenerator<ExecutionChunk, string, unknown> {
  const steps = await this.stepRepository.findSequenceByAgency(agencyId);

  let currentIndex = 0;
  let currentInput = initialInput;
  const retryCounters = new Map<string, number>();
  const originalStepInputs = new Map<string, string>();

  while (currentIndex < steps.length) {
    const step = steps[currentIndex];

    if (!originalStepInputs.has(step.id)) {
      originalStepInputs.set(step.id, currentInput);
    }

    const output = yield* this.executeStepNode(step, currentInput, options);

    if (step.isQualityGate) {
      const verdict = parseQualityVerdict(output);
      const attempt = (retryCounters.get(step.id) || 0) + 1;

      const gateEvent: QualityGateResultEvent = {
        type: 'quality-gate-result',
        stepId: step.id,
        passed: verdict.passed,
        feedback: verdict.feedback,
        attempt,
        maxRetries: step.maxRetries,
        ...(verdict.passed ? {} : { returnToStepId: step.returnToStepId }),
      };
      yield gateEvent;

      if (verdict.passed) {
        // Pass through the evaluated content (input to gate), not the verdict
        currentIndex++;
      } else {
        retryCounters.set(step.id, attempt);

        if (attempt >= step.maxRetries) {
          throw new Error(
            `Quality gate "${step.name}" failed after ${step.maxRetries} attempts. Last feedback: ${verdict.feedback}`,
          );
        }

        const returnToIndex = steps.findIndex((s) => s.id === step.returnToStepId);
        if (returnToIndex < 0) {
          throw new Error(
            `Quality gate "${step.name}" has invalid returnToStepId: "${step.returnToStepId}"`,
          );
        }

        const originalInput = originalStepInputs.get(step.returnToStepId!) || currentInput;
        currentInput = [
          '--- ORIGINAL INPUT ---',
          originalInput,
          '',
          `--- QUALITY GATE FEEDBACK (attempt ${attempt}/${step.maxRetries}) ---`,
          `The following output was rejected by the quality gate "${step.name}":`,
          verdict.feedback,
          '',
          'Please address the issues above and produce an improved output.',
        ].join('\n');

        currentIndex = returnToIndex;
      }
    } else {
      currentInput = output;
      currentIndex++;
    }
  }

  return currentInput;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun --config=test/bunfig.toml test test/unit/server/modules/steps/domain/services/step-execution-quality-gate.test.ts`
Expected: PASS (all 4 tests)

- [ ] **Step 5: Run ALL existing step execution tests to verify no regression**

Run: `bun --config=test/bunfig.toml test test/unit/server/modules/steps/`
Expected: All existing tests still PASS.

- [ ] **Step 6: Commit**

```bash
git add src/server/modules/steps/domain/services/step-execution.service.ts test/unit/server/modules/steps/domain/services/step-execution-quality-gate.test.ts
git commit -m "feat(steps): implement quality-gate execution loop in StepExecutionService"
```

---

## Task 7: Frontend — StepData and workflow-step-data

**Files:**
- Modify: `src/client/components/organisms/AgencyDetail/WorkflowBuilder/workflow-step-data.ts:8-44`

- [ ] **Step 1: Add quality-gate fields to StepData and mappers**

In `workflow-step-data.ts`:

Add to `StepData` interface (after line 16):

```typescript
isQualityGate?: boolean;
returnToStepId?: string;
maxRetries?: number;
```

Add to `StepLike` interface (after line 30):

```typescript
isQualityGate?: boolean | null;
returnToStepId?: string | null;
maxRetries?: number | null;
```

Add to `toStepData` return object (after line 42):

```typescript
isQualityGate: raw.isQualityGate ?? undefined,
returnToStepId: raw.returnToStepId ?? undefined,
maxRetries: raw.maxRetries ?? undefined,
```

- [ ] **Step 2: Commit**

```bash
git add src/client/components/organisms/AgencyDetail/WorkflowBuilder/workflow-step-data.ts
git commit -m "feat(steps): add quality-gate fields to frontend StepData type"
```

---

## Task 8: Frontend — StepNode quality-gate visual

**Files:**
- Modify: `src/client/components/organisms/AgencyDetail/WorkflowBuilder/StepNode.tsx:12-287`
- Modify: `src/client/components/organisms/AgencyDetail/WorkflowBuilder/StepNode.css`

- [ ] **Step 1: Add isQualityGate prop and visual treatment to StepNode**

In `StepNode.tsx`, add to `StepNodeProps` interface (after line 30):

```typescript
isQualityGate?: boolean;
returnToStepName?: string;
maxRetries?: number;
```

Add to component destructuring (after line 60):

```typescript
isQualityGate = false,
returnToStepName,
maxRetries,
```

Add to `classNames` array (after line 150):

```typescript
isQualityGate && 'step-node--quality-gate',
```

In the badges section (after line 206, inside the `<div className="step-node__badges">`), add:

```tsx
{isQualityGate && <Badge label="QA" variant="outline" size="sm" />}
{isQualityGate && returnToStepName && (
  <Typography variant="label" color="surface-variant" className="step-node__return-target">
    ↩ {returnToStepName}
  </Typography>
)}
{isQualityGate && maxRetries && (
  <Badge label={`Max ${maxRetries}`} variant="outline" size="sm" />
)}
```

- [ ] **Step 2: Add quality-gate CSS**

In `StepNode.css`, add:

```css
.step-node--quality-gate {
  border-color: var(--color-warning);
  background-color: color-mix(in srgb, var(--color-warning) 6%, var(--color-surface));
}

.step-node--quality-gate .step-node__header {
  border-bottom-color: color-mix(in srgb, var(--color-warning) 20%, transparent);
}

.step-node__return-target {
  font-size: var(--font-size-xs);
  opacity: 0.7;
}
```

- [ ] **Step 3: Commit**

```bash
git add src/client/components/organisms/AgencyDetail/WorkflowBuilder/StepNode.tsx src/client/components/organisms/AgencyDetail/WorkflowBuilder/StepNode.css
git commit -m "feat(steps): add quality-gate visual treatment to StepNode"
```

---

## Task 9: Frontend — StepEditPanel quality-gate controls

**Files:**
- Modify: `src/client/components/organisms/AgencyDetail/WorkflowBuilder/StepEditPanel.tsx:1-117`

- [ ] **Step 1: Add quality-gate fields to StepEditPanel**

Add to `StepEditPanelProps` (new props):

```typescript
allSteps?: { id: string; name: string; order: number }[];
```

Update the `onUpdate` callback type to include:

```typescript
onUpdate: (data: {
  name?: string;
  description?: string;
  agentId?: string;
  numberOfReexecutions?: number;
  isQualityGate?: boolean;
  returnToStepId?: string;
  maxRetries?: number;
}) => void;
```

Add to `form` state:

```typescript
isQualityGate: step.isQualityGate || false,
returnToStepId: step.returnToStepId || '',
maxRetries: step.maxRetries || 3,
```

The quality-gate toggle should only be shown when the step is NOT the entrypoint or output. Add a guard:

```typescript
const isFirstOrLast = step.order === 0 || !allSteps?.some((s) => s.order > step.order);
```

Add to JSX after the "Re-execuções" field (before the closing `</div>` of `step-edit-panel__fields`), wrapped in `{!isFirstOrLast && (...)}`:

```tsx
<div className="step-edit-field">
  <span className="step-edit-label">Quality Gate</span>
  <input
    type="checkbox"
    checked={form.isQualityGate}
    onChange={(e) => setForm((f) => ({
      ...f,
      isQualityGate: e.target.checked,
      ...(!e.target.checked ? { returnToStepId: '', maxRetries: 3 } : {}),
    }))}
  />
</div>
{form.isQualityGate && (
  <>
    <div className="step-edit-field">
      <span className="step-edit-label">Retornar para</span>
      <Select
        fullWidth
        value={form.returnToStepId}
        onChange={(e) => setForm((f) => ({ ...f, returnToStepId: e.target.value }))}
      >
        <option value="">Selecione...</option>
        {(allSteps || [])
          .filter((s) => s.order < step.order && s.id !== step.id)
          .map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
      </Select>
    </div>
    <div className="step-edit-field">
      <span className="step-edit-label">Máximo de tentativas</span>
      <Input
        type="number"
        value={String(form.maxRetries)}
        onChange={(e) => setForm((f) => ({
          ...f,
          maxRetries: Math.max(1, Math.min(10, Number(e.target.value))),
        }))}
      />
    </div>
  </>
)}
```

Update `handleSave` to include new fields:

```typescript
const handleSave = () => {
  onUpdate({
    name: form.name,
    description: form.description || undefined,
    agentId: form.agentId || undefined,
    numberOfReexecutions: form.numberOfReexecutions || undefined,
    isQualityGate: form.isQualityGate || undefined,
    returnToStepId: form.isQualityGate ? form.returnToStepId || undefined : undefined,
    maxRetries: form.isQualityGate ? form.maxRetries : undefined,
  });
};
```

- [ ] **Step 2: Update StepEditPanel callers**

Check where `StepEditPanel` is used (likely `WorkflowBuilder.tsx`) and pass `allSteps` prop with the step list.

- [ ] **Step 3: Commit**

```bash
git add src/client/components/organisms/AgencyDetail/WorkflowBuilder/StepEditPanel.tsx src/client/components/organisms/AgencyDetail/WorkflowBuilder/WorkflowBuilder.tsx
git commit -m "feat(steps): add quality-gate controls to StepEditPanel"
```

---

## Task 10: Frontend — useWorkflowSteps and WorkflowCanvas mutations

**Files:**
- Modify: `src/client/components/organisms/AgencyDetail/WorkflowBuilder/useWorkflowSteps.ts`
- Modify: `src/client/components/organisms/AgencyDetail/WorkflowBuilder/WorkflowCanvas.tsx`

- [ ] **Step 1: Pass quality-gate fields through useWorkflowSteps mutations**

In `useWorkflowSteps.ts`, ensure the `updateStep` mutation includes `isQualityGate`, `returnToStepId`, and `maxRetries` when they are present in the update data. Check the `updateStep` function signature and add these fields to the mutation payload.

- [ ] **Step 2: Pass isQualityGate and returnToStepName to StepNode in WorkflowCanvas**

Where `<StepNode>` is rendered in `WorkflowCanvas.tsx`, add:

```tsx
isQualityGate={step.isQualityGate}
returnToStepName={
  step.returnToStepId
    ? allSteps.find((s) => s.id === step.returnToStepId)?.name
    : undefined
}
maxRetries={step.maxRetries}
```

- [ ] **Step 3: Add return arrow rendering in WorkflowCanvas**

After the step nodes are rendered, add a dashed SVG arrow for each quality-gate step that has a `returnToStepId`. The arrow connects the quality-gate column to the return target column:

```tsx
{columns.map((col) => {
  const step = col.parentStep;
  if (!step.isQualityGate || !step.returnToStepId) return null;
  const targetIndex = columns.findIndex((c) => c.parentStep.id === step.returnToStepId);
  const gateIndex = columns.findIndex((c) => c.parentStep.id === step.id);
  if (targetIndex < 0 || gateIndex < 0) return null;

  return (
    <svg
      key={`return-arrow-${step.id}`}
      className="workflow-return-arrow"
      style={{
        position: 'absolute',
        pointerEvents: 'none',
      }}
    >
      <path
        d={/* compute curved path from gate column to target column */}
        stroke="var(--color-warning)"
        strokeWidth={2}
        strokeDasharray="6 4"
        fill="none"
        markerEnd="url(#arrowhead)"
      />
    </svg>
  );
})}
```

Note: The exact path computation depends on the layout. Use the column indices to calculate x/y positions. A simple approach is a curved line below the steps using a quadratic bezier. The implementation should be adapted to the actual DOM layout of `WorkflowCanvas`.

- [ ] **Step 4: Commit**

```bash
git add src/client/components/organisms/AgencyDetail/WorkflowBuilder/useWorkflowSteps.ts src/client/components/organisms/AgencyDetail/WorkflowBuilder/WorkflowCanvas.tsx
git commit -m "feat(steps): wire quality-gate fields through workflow mutations and canvas"
```

---

## Task 11: Frontend — quality-gate-result stream handling

**Files:**
- Modify: `src/client/utils/stream.ts:129-159`
- Modify: `src/client/hooks/useStreamEventHandler.ts:65-119`
- Modify: `src/client/types/index.ts`

- [ ] **Step 1: Route quality-gate-result events in stream.ts**

In `src/client/utils/stream.ts`, add a new `else if` branch after the subagent events block (after line 154) and before the error block:

```typescript
// Quality gate events
else if (streamPart.type === 'quality-gate-result') {
  onStreamEvent?.(streamPart as any);
}
```

Also update the `StreamEvent` type alias (line 8) to include quality-gate-result:

```typescript
export type StreamEvent = AppStreamEvent | QualityGateResultEvent;
```

And add the import at line 1:

```typescript
import type { AppStreamEvent, QualityGateResultEvent, SharedSubagentStreamEvent } from '@/shared/stream-events';
```

- [ ] **Step 2: Add quality-gate-result handling to useStreamEventHandler**

In `useStreamEventHandler.ts`, add a case in `handleStreamEvent` (inside the switch, before the closing brace):

```typescript
case 'quality-gate-result': {
  const qgPart: MessagePart = {
    type: 'text',
    text: event.passed
      ? `✓ Quality gate passed: ${event.feedback}`
      : `✗ Quality gate failed (attempt ${event.attempt}/${event.maxRetries}): ${event.feedback}`,
  };
  s.parts.push(qgPart);
  s.currentTextPart = null;
  s.fullResponse = '';
  onUpdate({ ...s });
  break;
}
```

Update the import for `StreamEvent` to include quality-gate-result fields, or cast the event appropriately since it now comes through `onStreamEvent`.

- [ ] **Step 3: Commit**

```bash
git add src/client/utils/stream.ts src/client/hooks/useStreamEventHandler.ts src/client/types/index.ts
git commit -m "feat(steps): route and handle quality-gate-result events in frontend stream"
```

---

## Task 12: Integration smoke test

**Files:**
- None new — uses existing test infrastructure

- [ ] **Step 1: Run full test suite**

Run: `bun --config=test/bunfig.toml test test/unit`
Expected: All tests pass, no regressions.

- [ ] **Step 2: Run typecheck**

Run: `npx tsc --noEmit`
Expected: No type errors.

- [ ] **Step 3: Run lint**

Run: `bunx biome check .`
Expected: No new lint errors (fix any introduced by changes).

- [ ] **Step 4: Final commit if any fixes needed**

```bash
git add -A
git commit -m "fix(steps): address lint and type issues from quality-gate implementation"
```
