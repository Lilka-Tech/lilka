import { useCallback, useEffect, useState } from 'react';
import { trpc } from '@/client/lilka/service';

interface TaskProgressChunk {
  taskId: string;
  stepId?: string;
  stepName?: string;
  type: 'text-delta' | 'reasoning' | 'tool-call' | 'tool-result' | 'step-start' | 'step-done' | 'error';
  text?: string;
  toolName?: string;
  args?: unknown;
  result?: unknown;
}

export interface ToolCallProgress {
  toolName: string;
  args?: unknown;
  result?: unknown;
  status: 'running' | 'done';
}

export interface StepProgress {
  stepId: string;
  stepName: string;
  text: string;
  reasoning: string;
  toolCalls: ToolCallProgress[];
  status: 'running' | 'done';
}

const FALLBACK_STEP_ID = '__current__';

export function getOrCreateTargetStep(steps: Map<string, StepProgress>, chunk: TaskProgressChunk): StepProgress {
  // If chunk has a concrete stepId, always materialize that step.
  if (chunk.stepId) {
    const existing = steps.get(chunk.stepId);
    if (existing) return existing;

    const created: StepProgress = {
      stepId: chunk.stepId,
      stepName: chunk.stepName || '',
      text: '',
      reasoning: '',
      toolCalls: [],
      status: 'running',
    };
    steps.set(chunk.stepId, created);
    return created;
  }

  // If there is exactly one running step, we can safely attribute the chunk to it.
  let runningStep: StepProgress | null = null;
  for (const step of steps.values()) {
    if (step.status !== 'running') continue;
    if (runningStep) {
      runningStep = null;
      break;
    }
    runningStep = step;
  }
  if (runningStep) return runningStep;

  // Otherwise keep ambiguous chunks isolated instead of attaching them to the wrong parallel step.
  const fallback: StepProgress = {
    stepId: FALLBACK_STEP_ID,
    stepName: '',
    text: '',
    reasoning: '',
    toolCalls: [],
    status: 'running',
  };
  steps.set(FALLBACK_STEP_ID, fallback);
  return fallback;
}

export function useTaskProgress(taskId: string, enabled: boolean) {
  const [steps, setSteps] = useState<Map<string, StepProgress>>(new Map());

  const reset = useCallback(() => setSteps(new Map()), []);

  useEffect(() => {
    if (!enabled || !taskId) {
      setSteps(new Map());
    }
  }, [enabled, taskId]);

  trpc.tasksRouter.subscribeToTaskProgress.useSubscription(
    { taskId: taskId ?? '' },
    {
      enabled: enabled && !!taskId,
      onData: (raw) => {
        const chunk = raw as unknown as TaskProgressChunk;
        setSteps((prev) => {
          const next = new Map(prev);

          switch (chunk.type) {
            case 'step-start': {
              if (chunk.stepId) {
                // If we had a fallback, migrate its data to the real step
                const fallback = next.get(FALLBACK_STEP_ID);
                if (fallback) {
                  next.delete(FALLBACK_STEP_ID);
                  next.set(chunk.stepId, {
                    ...fallback,
                    stepId: chunk.stepId,
                    stepName: chunk.stepName || '',
                  });
                } else {
                  next.set(chunk.stepId, {
                    stepId: chunk.stepId,
                    stepName: chunk.stepName || '',
                    text: '',
                    reasoning: '',
                    toolCalls: [],
                    status: 'running',
                  });
                }
              }
              break;
            }
            case 'step-done': {
              if (chunk.stepId) {
                const step = next.get(chunk.stepId);
                if (step) {
                  next.set(chunk.stepId, { ...step, status: 'done' });
                }
              }
              break;
            }
            case 'text-delta': {
              const current = getOrCreateTargetStep(next, chunk);
              next.set(current.stepId, {
                ...current,
                text: current.text + (chunk.text || ''),
              });
              break;
            }
            case 'reasoning': {
              const current = getOrCreateTargetStep(next, chunk);
              next.set(current.stepId, {
                ...current,
                reasoning: current.reasoning + (chunk.text || ''),
              });
              break;
            }
            case 'tool-call': {
              if (chunk.toolName) {
                const current = getOrCreateTargetStep(next, chunk);
                next.set(current.stepId, {
                  ...current,
                  toolCalls: [...current.toolCalls, { toolName: chunk.toolName, args: chunk.args, status: 'running' }],
                });
              }
              break;
            }
            case 'tool-result': {
              if (chunk.toolName) {
                const current = getOrCreateTargetStep(next, chunk);
                const toolCalls = current.toolCalls.map((tc) =>
                  tc.toolName === chunk.toolName && tc.status === 'running' ? { ...tc, result: chunk.result, status: 'done' as const } : tc,
                );
                next.set(current.stepId, { ...current, toolCalls });
              }
              break;
            }
            case 'error': {
              const current = getOrCreateTargetStep(next, chunk);
              next.set(current.stepId, {
                ...current,
                text: `${current.text}\nErro: ${chunk.text || 'unknown'}`,
              });
              break;
            }
          }

          return next;
        });
      },
    },
  );

  return { steps, reset };
}
