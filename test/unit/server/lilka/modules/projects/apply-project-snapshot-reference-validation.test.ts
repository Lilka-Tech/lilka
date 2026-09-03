import { describe, expect, it } from 'bun:test';
import { ApplyProjectSnapshotUseCase } from '@/server/lilka/projects/domain/use-cases/apply-project-snapshot.use-case';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

const validate = (snapshot: unknown) =>
  (Object.create(ApplyProjectSnapshotUseCase.prototype) as { assertAllReferences(value: unknown): void }).assertAllReferences(snapshot);

describe('ApplyProjectSnapshotUseCase strict reference prevalidation', () => {
  it('rejects missing meta membership refs before writes', () => {
    expect(() => validate({ ...EMPTY_PROJECT_SNAPSHOT, meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, linkedAgentRefs: ['agent:missing'] } })).toThrow(
      'Snapshot linked agent ref is missing',
    );
    expect(() => validate({ ...EMPTY_PROJECT_SNAPSHOT, meta: { ...EMPTY_PROJECT_SNAPSHOT.meta, linkedAgencyRefs: ['agency:missing'] } })).toThrow(
      'Snapshot linked agency ref is missing',
    );
  });

  it('rejects missing improvement targets before writes', () => {
    expect(() =>
      validate({
        ...EMPTY_PROJECT_SNAPSHOT,
        improvements: [{ ref: 'tool:proposal', targetType: 'agent', targetRef: 'agent:missing' }],
      }),
    ).toThrow('Snapshot improvement target ref is missing');
  });

  it('rejects direct and indirect sub-agency cycles before writes', () => {
    const agency = (ref: string, subAgencyRef: string) => ({
      ref,
      name: ref,
      description: null,
      steps: [
        {
          ref: `step:${ref}`,
          name: `Step ${ref}`,
          description: null,
          order: 0,
          stepKind: 'normal',
          maxRetries: 3,
          agentRef: null,
          subAgencyRef,
          parentRef: null,
          allowedNextStepRefs: [],
        },
      ],
      versions: [],
    });

    expect(() =>
      validate({
        ...EMPTY_PROJECT_SNAPSHOT,
        harness: { ...EMPTY_PROJECT_SNAPSHOT.harness, agencies: [agency('agency:a', 'agency:a')] },
      }),
    ).toThrow(/contain a cycle/i);

    expect(() =>
      validate({
        ...EMPTY_PROJECT_SNAPSHOT,
        harness: {
          ...EMPTY_PROJECT_SNAPSHOT.harness,
          agencies: [agency('agency:a', 'agency:b'), agency('agency:b', 'agency:c'), agency('agency:c', 'agency:a')],
        },
      }),
    ).toThrow(/contain a cycle/i);
  });
});
