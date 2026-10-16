import { describe, expect, it, mock } from 'bun:test';
import { ProjectLilkagentSeedService } from '@/server/lilka/agents/domain/services/project-lilkagent.seed.service';
import { LILKAGENT_NAME } from '@/server/shared/constants/lilkagent.constants';

describe('ProjectLilkagentSeedService', () => {
  it('creates lilkagent when the project has no default agent', async () => {
    const createAgentUseCase = { execute: mock(async () => ({ id: 'agent-1' })) };
    const service = new ProjectLilkagentSeedService(
      { info: mock(() => undefined) } as any,
      { execute: mock(async () => []) } as any,
      createAgentUseCase as any,
      { execute: mock(async () => undefined) } as any,
    );

    await service.ensureForProject('project-1');

    expect(createAgentUseCase.execute).toHaveBeenCalledWith(
      expect.objectContaining({ name: LILKAGENT_NAME, scopeProjectId: 'project-1' }),
      { nativeIdentityMigration: true },
    );
  });

  it('skips creation when lilkagent or a legacy default already exists in the project', async () => {
    const createAgentUseCase = { execute: mock(async () => ({ id: 'agent-1' })) };
    const service = new ProjectLilkagentSeedService(
      { info: mock(() => undefined) } as any,
      { execute: mock(async () => [{ id: 'existing', name: 'Assistente Geral' }]) } as any,
      createAgentUseCase as any,
      { execute: mock(async () => undefined) } as any,
    );

    await service.ensureForProject('project-1');

    expect(createAgentUseCase.execute).not.toHaveBeenCalled();
  });
});
