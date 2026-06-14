import { describe, expect, it } from 'bun:test';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PublishProjectCapabilityUseCase } from '@server/api/project-capabilities/domain/use-cases/publish-project-capability.use-case';
import { ProjectCapabilityKind } from '@/server/shared/enums/project/project-capability-kind.enum';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';

const logger = {
  info: () => undefined,
} as any;

describe('PublishProjectCapabilityUseCase', () => {
  it('blocks literal MCP env values when redactSecretsOnShare is enabled', async () => {
    const repository = {
      assertMinRole: async () => ({ role: 'editor' }),
      getOrCreatePolicy: async () => ({ redactSecretsOnShare: true }),
      publishWithAutoSlug: async () => {
        throw new Error('should not publish');
      },
    } as any;
    const useCase = new PublishProjectCapabilityUseCase(logger, repository);

    await expect(
      useCase.execute('editor-1', {
        projectId: 'project-1',
        kind: ProjectCapabilityKind.MCP,
        name: 'Filesystem MCP',
        payload: {
          name: 'Filesystem MCP',
          transport: McpTransport.STDIO,
          command: 'npx',
          env: { API_KEY: 'literal-secret-value' },
        },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('allows MCP env secret references when redactSecretsOnShare is enabled', async () => {
    const published: any[] = [];
    const repository = {
      assertMinRole: async () => ({ role: 'editor' }),
      getOrCreatePolicy: async () => ({ redactSecretsOnShare: true }),
      publishWithAutoSlug: async (_userId: string, command: any) => {
        published.push(command);
        return {
          capability: { id: 'cap-1', slug: 'filesystem-mcp' },
          version: { id: 'ver-1', version: 1 },
        };
      },
    } as any;
    const useCase = new PublishProjectCapabilityUseCase(logger, repository);

    const result = await useCase.execute('editor-1', {
      projectId: 'project-1',
      kind: ProjectCapabilityKind.MCP,
      name: 'Filesystem MCP',
      payload: {
        name: 'Filesystem MCP',
        transport: McpTransport.STDIO,
        command: 'npx',
        env: { API_KEY: 'secret:API_KEY' },
      },
    });

    expect(result.capability.id).toBe('cap-1');
    expect(published[0].payload.env.API_KEY).toBe('secret:API_KEY');
  });

  it('prevents viewers from publishing capabilities', async () => {
    const repository = {
      assertMinRole: async () => {
        throw new ForbiddenException('Requires editor role or higher');
      },
      getOrCreatePolicy: async () => ({ redactSecretsOnShare: true }),
      publishWithAutoSlug: async () => {
        throw new Error('should not publish');
      },
    } as any;
    const useCase = new PublishProjectCapabilityUseCase(logger, repository);

    await expect(
      useCase.execute('viewer-1', {
        projectId: 'project-1',
        kind: ProjectCapabilityKind.SKILL,
        name: 'Viewer Skill',
        payload: {
          files: [{ path: 'SKILL.md', content: 'nope' }],
          scripts: [],
        },
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
