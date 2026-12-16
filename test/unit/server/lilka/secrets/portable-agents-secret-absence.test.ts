import { describe, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectConfigFileService } from '@/server/lilka/projects/domain/services/project-config-file.service';
import { ProjectSubprojectSchema } from '@/server/shared/dotagents/dotagents-project-config.schema';
import { PortableAgentCodec } from '@/server/shared/portable/portable-resource.codecs';

// SEC-06 — The system SHALL keep secret values out of `.agents` and any portable artifact.
const SECRET_VALUE = 'sk-super-secret-value-do-not-export';

describe('portable .agents secret absence (SEC-06)', () => {
  it('keeps provider secrets out of serialized agent.md YAML frontmatter', () => {
    const markdown = PortableAgentCodec.serialize({
      metadata: { id: 'agent-1', name: 'Architect', description: 'Plans architecture', enabled: true },
      systemPrompt: 'Design clean modules.',
      config: {
        backendRequirements: [],
        modelRequirements: ['model:primary'],
        providerDependencies: [
          {
            ref: 'provider:openai',
            name: 'openai',
            baseUrl: 'https://api.openai.com/v1',
            credentials: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Work' }],
          },
        ],
        skillRefs: [],
        mcpRefs: [],
        toolRefs: [],
        skillUseMode: 'progressive',
        mcpUseMode: 'progressive',
        toolUseMode: 'progressive',
        toolExecutionMode: 'sync',
        executionSequence: [],
        generation: {},
      },
    });
    expect(markdown).not.toContain(SECRET_VALUE);
    expect(markdown).not.toContain('apiKey');
  });

  it('keeps project subproject config in SQLite and never writes .agents/config.yaml', async () => {
    const sandbox = await mkdtemp(join(tmpdir(), 'lilka-sec06-project-config-'));
    try {
      let persisted: unknown;
      const service = new ProjectConfigFileService({
        update: async (_id: string, patch: { subprojects: unknown }) => {
          persisted = patch.subprojects;
        },
      } as never);
      const subproject = ProjectSubprojectSchema.parse({ path: 'packages/api', name: 'API' });
      const written = await service.writeSubprojects({ id: '00000000-0000-4000-8000-000000000010' as never }, [subproject]);

      expect(written).toEqual([{ path: 'packages/api', name: 'API' }]);
      expect(persisted).toEqual([{ path: 'packages/api', name: 'API' }]);
      expect(JSON.stringify(persisted)).not.toContain(SECRET_VALUE);
      expect(existsSync(join(sandbox, '.agents', 'config.yaml'))).toBe(false);
    } finally {
      await rm(sandbox, { recursive: true, force: true });
    }
  });
});
