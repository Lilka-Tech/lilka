# Quality Gate Step — Design Specification

**Date:** 2026-03-29
**Status:** Approved
**Author:** Brainstorming session

---

## Overview

Add a new step type — **quality-gate** — to the Lilka workflow system. A quality-gate step evaluates the output of a previous step against user-defined quality criteria. If the evaluation fails, execution loops back to a configurable earlier step with feedback, allowing the agent to retry. If max retries are exhausted, the task fails.

## Design Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Step type discrimination | By property (`isQualityGate`) | Matches existing pattern (no enum) |
| Quality criteria format | Free-text in `description` | Consistent with other steps |
| Re-execution input | Original input + gate feedback | Gives agent full context to improve |
| Max retries behavior | Task fails on limit | Simple, safe, extensible later |
| Agent assignment | Required, dedicated agent | Separation: producer ≠ reviewer |
| Verdict format | Structured JSON from agent | Single call, cheap, reliable |
| Return target | Any earlier step (user-configured) | Full flexibility via `returnToStepId` |
| Retry feedback | Compounds across attempts | Intentional: agent sees full retry history |

---

## 1. Data Model — StepEntity

### New fields

```typescript
// StepEntity additions
isQualityGate: boolean       // default: false
returnToStepId: UUID | null  // target step when gate fails
maxRetries: number           // default: 3, range: 1–10
```

### Validation rules

- `isQualityGate = true` requires `agentId` (the evaluator agent)
- `isQualityGate = true` requires `returnToStepId` pointing to a **root-level sequential step** (not a parallel child) with lower `order` in the same agency
- `isQualityGate` is mutually exclusive with `subAgencyId` and `parallelChildren`
- `maxRetries` is only relevant when `isQualityGate = true`
- `description` serves as the quality criteria prompt — no new field needed
- The existing `numberOfReexecutions` field serves a different purpose (agent-level retry within a single step execution). `maxRetries` controls the quality-gate loop count. No overlap.

### TypeORM column definitions

```typescript
@Column({ default: false })
isQualityGate: boolean;

@Column({ type: 'uuid', nullable: true })
returnToStepId: string | null;

@ManyToOne(() => StepEntity, { nullable: true, onDelete: 'RESTRICT' })
@JoinColumn({ name: 'returnToStepId' })
returnToStep: StepEntity | null;

@Column({ default: 3 })
maxRetries: number;
```

**Note on `onDelete: 'RESTRICT'`:** Prevents deleting a step that is the return target of a quality-gate. The user must first update or remove the quality-gate configuration before deleting the target step. This avoids leaving quality-gates in an invalid state with a null `returnToStepId`.

---

## 2. Agent Verdict Format

The quality-gate prompt appends format instructions to the user-defined criteria:

```
{user-defined criteria from step.description}

---
Evaluate the content above against the quality criteria.
Respond ONLY with a JSON object:
{"passed": true/false, "feedback": "explanation of what passed or failed"}
```

### Parsing rules

- Extract JSON from the agent response (handle markdown code fences)
- If JSON parse fails → treat as **failure** with generic feedback, counts as one attempt
- `passed` must be a boolean
- `feedback` must be a non-empty string

---

## 3. Execution Flow — StepExecutionService

### Current flow (linear)

```
FOR each step in ordered sequence:
  output = executeStepNode(step, currentInput)
  currentInput = output
```

### New flow (supports loops)

```
steps = loadOrderedSteps(agencyId)
currentIndex = 0
currentInput = initialInput
retryCounters = {}       // Map<gateStepId, number>
originalStepInputs = {}  // Map<stepId, string> — tracks FIRST-EVER inputs (never overwritten)

WHILE currentIndex < steps.length:
  step = steps[currentIndex]

  // Track the FIRST input this step ever received (immutable once set)
  if step.id not in originalStepInputs:
    originalStepInputs[step.id] = currentInput

  output = executeStepNode(step, currentInput)

  IF step.isQualityGate:
    verdict = parseQualityVerdict(output)
    EMIT quality-gate-result event

    IF verdict.passed:
      // currentInput remains the evaluated content (input TO the gate)
      // Do NOT assign output (the verdict JSON) to currentInput
      currentIndex++
    ELSE:
      retryCounters[step.id] = (retryCounters[step.id] || 0) + 1

      IF retryCounters[step.id] >= step.maxRetries:
        FAIL task: "Quality gate '{step.name}' failed after {max} attempts"

      returnToIndex = findIndex(steps, step.returnToStepId)
      ASSERT returnToIndex >= 0, "returnToStepId must reference a root-level step"

      currentInput = buildRetryInput(
        originalInput: originalStepInputs[step.returnToStepId],
        feedback: verdict.feedback,
        attempt: retryCounters[step.id]
      )
      currentIndex = returnToIndex
  ELSE:
    currentInput = output
    currentIndex++
```

### Key changes

- `FOR` loop → `WHILE` loop with manual index control
- `retryCounters` map tracks attempts per quality-gate step
- `originalStepInputs` map preserves the **first-ever** input each step received (immutable — never cleared or overwritten on retry). This ensures retry composition always uses the truly original input, not compounded retry prompts.
- On gate pass: the **evaluated content** (input to the gate, not the verdict JSON) flows forward. Implementation note: `currentInput` is never reassigned to `output` in the gate-pass branch — if someone refactors to assign `currentInput = output` before the IF check, the gate would incorrectly pass the verdict JSON forward.
- `findIndex` asserted to be >= 0 as a safety guard (should never fail if validations are correct)

### Compounding feedback behavior

On retry attempt N, the target step receives: `original input + feedback from attempt N`. Each retry overwrites the previous feedback — the agent sees only the latest failure reason alongside the truly original input. This keeps the prompt size stable across retries.

---

## 4. Retry Input Composition

When a quality-gate fails and loops back, the target step receives:

```
--- ORIGINAL INPUT ---
{the first-ever input this step received, before any retries}

--- QUALITY GATE FEEDBACK (attempt {N}/{maxRetries}) ---
The following output was rejected by the quality gate "{gateName}":
{verdict.feedback}

Please address the issues above and produce an improved output.
```

---

## 5. DTOs

### CreateStepInput additions

```typescript
isQualityGate?: z.boolean().optional()
returnToStepId?: z.string().uuid().optional()
maxRetries?: z.number().int().min(1).max(10).optional()
```

### UpdateStepInput additions

Same optional fields as create.

### Service-level validations

- `returnToStepId` must reference a step in the same agency
- `returnToStepId` must reference a **root-level step** (`parentId` is null) — parallel children cannot be return targets
- `returnToStepId` step must have `order` less than the quality-gate step
- If `isQualityGate = true` and `returnToStepId` missing → validation error
- If `isQualityGate = true` and `agentId` missing → validation error
- If `isQualityGate = false`, `returnToStepId` and `maxRetries` are ignored

### Reorder validations

When steps are reordered (`updateStep` with new `order`):
- If the moved step is a `returnToStep` target of a quality-gate, reject the reorder if it would place it at or after the quality-gate's `order`
- If a quality-gate is moved, reject if its `returnToStepId` target would no longer be before it

### Delete validations

- `onDelete: 'RESTRICT'` on the `returnToStep` relation prevents deleting a step that is a quality-gate's return target. The database will reject the delete; the service should catch this and return a clear error: "Cannot delete step '{name}': it is the return target of quality gate '{gateName}'"

---

## 6. Lifecycle Events & Streaming

### New event type

```typescript
type QualityGateResultEvent = {
  type: 'quality-gate-result'
  stepId: string
  passed: boolean
  feedback: string
  attempt: number
  maxRetries: number
  returnToStepId?: string  // present only on failure
}
```

### Integration with TaskProgressChunk

Add `'quality-gate-result'` to the `TaskProgressChunkSchema` discriminated union. The `quality-gate-result` event is **emitted directly by StepExecutionService** (not by the lifecycle service's chunk mapper). It is yielded as an `ExecutionChunk` from the generator, similar to how `step-context` events are yielded inline. The existing `mapChunkToTaskProgress` mapper in `task-progress-chunk.mapper.ts` must add a case for `'quality-gate-result'` to forward it to the task stream (the current `default: return null` branch would silently drop it otherwise).

### Emission sequence

```
1. step-context { stepId: qualityGateId }     — UI highlights gate step
2. text-delta chunks                           — agent evaluation streams
3. quality-gate-result { passed, feedback }    — verdict (yielded by StepExecutionService)
4a. If passed: step-context for next step      — flow continues
4b. If failed: step-context for returnToStep   — loop back
```

---

## 7. Frontend — WorkflowBuilder

### StepNode visual

- Quality-gate steps display a distinct icon (shield/checkpoint) and accent color
- Badge shows "QA" or "Quality Gate"
- Displays return target: "↩ Returns to: {stepName}"
- Shows max retries: "Max: {n} attempts"

### StepEditPanel

When "Quality Gate" toggle is activated:
- **Dropdown "Return to"** — lists root-level steps (non-parallel) with lower `order` in the agency
- **Numeric input "Max retries"** — default 3, range 1–10
- **Description label** changes to "Quality criteria"
- **Agent selector** becomes required (validation enforced)

When toggled off:
- `returnToStepId` and `maxRetries` are cleared

### WorkflowCanvas

- A dashed/colored return arrow from the quality-gate step to the return target step, visually indicating the retry loop
- During execution, if a gate fails, the canvas animates the return flow

### Validation rules

- Cannot set `returnToStepId` to a step that comes after the quality-gate
- Cannot set `returnToStepId` to the quality-gate step itself
- Cannot set `returnToStepId` to a parallel child step
- Cannot make first step ("Entrypoint") a quality-gate
- Cannot make last step ("Output") a quality-gate
- Reordering a step is blocked if it would break a quality-gate's `returnToStepId` invariant (target must be before gate)
- Deleting a step that is a return target of a quality-gate is blocked (enforced by DB + service-level error message)

---

## 8. Execution UX (runtime)

During task execution when a quality-gate is reached:

| Event | UI behavior |
|-------|------------|
| Gate starts | Step highlighted, label "Evaluating..." |
| Gate passes | Success indicator, flow continues |
| Gate fails (retry available) | Warning: "Quality gate failed (attempt 1/3) — returning to {stepName}" |
| Gate fails (max reached) | Error: task fails with detailed feedback |

---

## 9. Execution Persistence

Each quality-gate execution and each retry of previous steps creates individual execution records:

```
Execution 1: Step 1         (input → output1)
Execution 2: Step 2         (output1 → output2)
Execution 3: QualityGate    (output2 → {passed: false, feedback: "..."})
Execution 4: Step 2 [retry] (original + feedback → output2_v2)
Execution 5: QualityGate    (output2_v2 → {passed: true, feedback: "..."})
Execution 6: Step 3         (output2_v2 → finalOutput)
```

This provides full auditability of the retry loop.

---

## 10. Files to Modify/Create

### Backend

| File | Change |
|------|--------|
| `steps/domain/entities/step.entity.ts` | Add `isQualityGate`, `returnToStepId`, `maxRetries`, `returnToStep` relation with `onDelete: 'RESTRICT'` |
| `steps/domain/repositories/step.repository.ts` | Load `returnToStep` relation in `findSequenceByAgency` |
| `steps/domain/mappers/step.mapper.ts` | Map new fields in `toStepDto` |
| `steps/inbound/dtos/step.dtos.ts` | Add fields to Create/Update DTOs |
| `steps/domain/services/step.service.ts` | Add quality-gate validations (create, update, reorder, delete) |
| `steps/domain/services/step-execution.service.ts` | Refactor to WHILE loop, add retry logic, verdict parsing, yield `quality-gate-result` events |
| `steps/domain/events/step-lifecycle.event.ts` | Add `QualityGateResultEvent` type |
| `steps/domain/services/step-execution-lifecycle.service.ts` | Emit quality-gate-result events |
| `tasks/domain/services/task-progress-chunk.mapper.ts` | Add `quality-gate-result` case to mapper (prevent silent drop) |
| `tasks/inbound/dtos/task.dtos.ts` | Add `quality-gate-result` to `TaskProgressChunkSchema` |

### Frontend

| File | Change |
|------|--------|
| `WorkflowBuilder/StepNode.tsx` | Quality-gate visual variant |
| `WorkflowBuilder/StepEditPanel.tsx` | QA toggle, return-to dropdown (root-level only), max retries input |
| `WorkflowBuilder/WorkflowCanvas.tsx` | Return arrow rendering |
| `WorkflowBuilder/workflow-step-data.ts` | Add QA fields to StepData type |
| `WorkflowBuilder/useWorkflowSteps.ts` | Pass QA fields in mutations, add reorder validation |
| `client/types/index.ts` | Add QualityGateResultEvent type |
| `client/hooks/useStreamEventHandler.ts` | Handle quality-gate-result events |

### Shared

| File | Change |
|------|--------|
| `shared/` | Quality gate verdict types (if shared types pattern exists) |

---

## Out of Scope

- Soft-fail behavior (continue on max retries) — future extension
- Structured checklist criteria — kept as free-text for now
- Quality-gate on parallel steps — only sequential leaf steps for v1
- Resuming from mid-quality-gate on task retry — full re-execution on task retry
