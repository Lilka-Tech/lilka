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
});
