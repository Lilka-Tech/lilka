import { describe, expect, it } from 'bun:test';
import { StepExecutionService } from '@/server/modules/steps/domain/services/step-execution.service';
import { collectGeneratorResult } from '../../../../../../utils/collect-generator-result';

describe('StepExecutionService quality-gate', () => {
  function createMockService(steps: any[], agentResponsesByStepId: Map<string, string[]>) {
    const callCounts = new Map<string, number>();
    const persistedExecutions: any[] = [];

    const agentToStep = new Map<string, string>();
    for (const step of steps) {
      if (step.agent?.id) {
        agentToStep.set(step.agent.id, step.id);
      }
    }

    const service = new StepExecutionService(
      {
        findSequenceByAgency: async () => steps,
      } as any,
      {
        generateStream: async function* (agent: any) {
          const stepId = agentToStep.get(agent.id) || 'unknown';
          const count = callCounts.get(stepId) || 0;
          callCounts.set(stepId, count + 1);
          const responses = agentResponsesByStepId.get(stepId) || ['default output'];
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

  it('passes through when quality gate verdict is passed=true', async () => {
    const steps = [
      { id: 'step-1', name: 'Write content', description: 'Write content', agent: { id: 'a1' }, parallelChildren: [], isQualityGate: false, maxRetries: 3 },
      { id: 'gate-1', name: 'Check quality', description: 'Check quality', agent: { id: 'a2' }, parallelChildren: [], isQualityGate: true, returnToStepId: 'step-1', maxRetries: 3 },
    ];
    const responses = new Map([
      ['step-1', ['good content']],
      ['gate-1', ['{"passed": true, "feedback": "All criteria met"}']],
    ]);

    const { service } = createMockService(steps, responses);
    const { result } = await collectGeneratorResult(
      service.executeStepSequence('agency-1', 'initial input'),
    );

    expect(result).toBe('good content');
  });

  it('retries on quality gate failure and passes on second attempt', async () => {
    const steps = [
      { id: 'step-1', name: 'Write', description: 'Write', agent: { id: 'a1' }, parallelChildren: [], isQualityGate: false, maxRetries: 3 },
      { id: 'gate-1', name: 'Check', description: 'Check', agent: { id: 'a2' }, parallelChildren: [], isQualityGate: true, returnToStepId: 'step-1', maxRetries: 3 },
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
      { id: 'step-1', name: 'Write', description: 'Write', agent: { id: 'a1' }, parallelChildren: [], isQualityGate: false, maxRetries: 3 },
      { id: 'gate-1', name: 'Check', description: 'Check', agent: { id: 'a2' }, parallelChildren: [], isQualityGate: true, returnToStepId: 'step-1', maxRetries: 2 },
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
      { id: 'step-1', name: 'Write', description: 'Write', agent: { id: 'a1' }, parallelChildren: [], isQualityGate: false, maxRetries: 3 },
      { id: 'gate-1', name: 'Check', description: 'Check', agent: { id: 'a2' }, parallelChildren: [], isQualityGate: true, returnToStepId: 'step-1', maxRetries: 3 },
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
