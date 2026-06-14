import { describe, expect, it } from 'bun:test';
import { CreateProjectInputSchema, SyncProjectInputSchema } from '@server/api/projects/inbound/dtos/project.dto';
import { EMPTY_PROJECT_SNAPSHOT } from '@/server/shared/schemas/project-snapshot.schema';

describe('project API DTO schemas', () => {
  it('defaults create project snapshots to the empty canonical snapshot', () => {
    expect(
      CreateProjectInputSchema.parse({
        name: 'Workspace',
      }),
    ).toMatchObject({
      name: 'Workspace',
      visibility: 'private',
      snapshot: EMPTY_PROJECT_SNAPSHOT,
    });
  });

  it('rejects create project snapshots with unsupported schema versions', () => {
    expect(() =>
      CreateProjectInputSchema.parse({
        name: 'Workspace',
        snapshot: {
          ...EMPTY_PROJECT_SNAPSHOT,
          schemaVersion: 99,
        },
      }),
    ).toThrow();
  });

  it('requires sync snapshots to match the project snapshot schema', () => {
    expect(
      SyncProjectInputSchema.parse({
        id: 'project-1',
        version: 1,
        snapshot: EMPTY_PROJECT_SNAPSHOT,
      }),
    ).toEqual({
      id: 'project-1',
      version: 1,
      snapshot: EMPTY_PROJECT_SNAPSHOT,
    });
  });

  it('rejects sync payloads with legacy free-form snapshots', () => {
    expect(() =>
      SyncProjectInputSchema.parse({
        id: 'project-1',
        version: 1,
        snapshot: { fresh: true },
      }),
    ).toThrow();
  });
});
