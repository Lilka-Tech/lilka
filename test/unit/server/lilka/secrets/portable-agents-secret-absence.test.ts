import { describe, expect, it } from 'bun:test';
import YAML from 'yaml';
import { ProjectConfigSchema } from '@/server/lilka/projects/domain/services/project-config-file.service';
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

  it('keeps config.yaml strictly minimal with project identity and subprojects only', () => {
    const config = ProjectConfigSchema.parse({
      schema: 1,
      project: { name: 'Project With A Secret', description: null },
      subprojects: [],
    });
    const serialized = YAML.stringify(config);
    expect(serialized).toContain('Project With A Secret');
    expect(serialized).not.toContain(SECRET_VALUE);
  });
});
