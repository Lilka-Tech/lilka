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
- `isQualityGate = true` requires `returnToStepId` pointing to a step with lower `order` in the same agency
- `isQualityGate` is mutually exclusive with `subAgencyId` and `parallelChildren`
- `maxRetries` is only relevant when `isQualityGate = true`
- `description` serves as the quality criteria prompt — no new field needed

### TypeORM column definitions

```typescript
@Column({ default: false })
isQualityGate: boolean;

@Column({ type: 'uuid', nullable: true })
returnToStepId: string | null;

@ManyToOne(() => StepEntity, { nullable: true, onDelete: 'SET NULL' })
@JoinColumn({ name: 'returnToStepId' })
returnToStep: StepEntity | null;

@Column({ default: 3 })
maxRetries: number;
```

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
retryCounters = {}   // Map<stepId, number>
stepInputs = {}      // Map<stepId, string> — tracks original inputs

WHILE currentIndex < steps.length:
  step = steps[currentIndex]

  // Track original input for potential retry
  if step.id not in stepInputs:
    stepInputs[step.id] = currentInput

  output = executeStepNode(step, currentInput)

  IF step.isQualityGate:
    verdict = parseQualityVerdict(output)
    EMIT quality-gate-result event

    IF verdict.passed:
      // Pass through the content that was evaluated (the input TO the gate), not the verdict JSON
      // currentInput is already the evaluated content — no reassignment needed
      currentIndex++
    ELSE:
      retryCounters[step.id] = (retryCounters[step.id] || 0) + 1

      IF retryCounters[step.id] >= step.maxRetries:
        FAIL task: "Quality gate '{step.name}' failed after {max} attempts"

      returnToIndex = findIndex(steps, step.returnToStepId)
      currentInput = buildRetryInput(
        originalInput: stepInputs[step.returnToStepId],
        feedback: verdict.feedback
      )
      // Clear stored inputs for steps that will re-execute
      for i in [returnToIndex..currentIndex]:
        delete stepInputs[steps[i].id]
      currentIndex = returnToIndex
  ELSE:
    currentInput = output
    currentIndex++
```

### Key changes

- `FOR` loop → `WHILE` loop with manual index control
- `retryCounters` map tracks attempts per quality-gate step
- `stepInputs` map preserves original inputs for retry composition
- On gate pass: the **evaluated content** (not the verdict JSON) flows forward
- On retry: stored inputs for re-executed steps are cleared so they capture fresh inputs

---

## 4. Retry Input Composition

When a quality-gate fails and loops back, the target step receives:

```
--- ORIGINAL INPUT ---
{original input the step received on first execution}

--- QUALITY GATE FEEDBACK ---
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
- `returnToStepId` step must have `order` less than the quality-gate step
- If `isQualityGate = true` and `returnToStepId` missing → validation error
- If `isQualityGate = true` and `agentId` missing → validation error
- If `isQualityGate = false`, `returnToStepId` and `maxRetries` are ignored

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

Add `'quality-gate-result'` to the `TaskProgressChunkSchema` discriminated union so the frontend receives it through the existing streaming pipeline.

### Emission sequence

```
1. step-context { stepId: qualityGateId }     — UI highlights gate step
2. text-delta chunks                           — agent evaluation streams
3. quality-gate-result { passed, feedback }    — verdict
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
- **Dropdown "Return to"** — lists steps with lower `order` in the agency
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
- Cannot make first step ("Entrypoint") a quality-gate
- Cannot make last step ("Output") a quality-gate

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
| `steps/domain/entities/step.entity.ts` | Add `isQualityGate`, `returnToStepId`, `maxRetries`, `returnToStep` relation |
| `steps/domain/repositories/step.repository.ts` | Load `returnToStep` relation in `findSequenceByAgency` |
| `steps/domain/mappers/step.mapper.ts` | Map new fields in `toStepDto` |
| `steps/inbound/dtos/step.dtos.ts` | Add fields to Create/Update DTOs |
| `steps/domain/services/step.service.ts` | Add quality-gate validations |
| `steps/domain/services/step-execution.service.ts` | Refactor to WHILE loop, add retry logic, verdict parsing |
| `steps/domain/events/step-lifecycle.event.ts` | Add `QualityGateResultEvent` |
| `steps/domain/services/step-execution-lifecycle.service.ts` | Emit quality-gate-result events |
| `tasks/domain/services/task-progress-chunk.mapper.ts` | Map quality-gate-result chunks |
| `tasks/inbound/dtos/task.dtos.ts` | Add `quality-gate-result` to `TaskProgressChunkSchema` |

### Frontend

| File | Change |
|------|--------|
| `WorkflowBuilder/StepNode.tsx` | Quality-gate visual variant |
| `WorkflowBuilder/StepEditPanel.tsx` | QA toggle, return-to dropdown, max retries input |
| `WorkflowBuilder/WorkflowCanvas.tsx` | Return arrow rendering |
| `WorkflowBuilder/workflow-step-data.ts` | Add QA fields to StepData type |
| `WorkflowBuilder/useWorkflowSteps.ts` | Pass QA fields in mutations |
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
