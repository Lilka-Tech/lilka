import { UserHookTools } from '@/server/lilka/tools/outbound/tools/lilka/user-hook.tools';
import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { Test } from '@nestjs/testing';
import { QueryAgencyByIdUseCase } from '@/server/lilka/agencies/domain/use-cases/query-agency-by-id.use-case';
import { AgencyVersionRepository } from '@/server/lilka/agency-versions/application/repositories/agency-version.repository';
import { QueryAgentByIdUseCase } from '@/server/lilka/agents/domain/use-cases/query-agent-by-id.use-case';
import { ProjectHarnessService } from '@/server/lilka/harness/application/services/project-harness.service';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { AgencyVersionTools } from '@/server/lilka/tools/outbound/tools/lilka/agency-version.tools';
import { HarnessTools } from '@/server/lilka/tools/outbound/tools/lilka/harness.tools';
import { HookTools } from '@/server/lilka/tools/outbound/tools/lilka/hook.tools';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';

describe('harness tool Nest providers', () => {
  it('resolves real constructor tokens and registers executable operations', async () => {
    const registered = new Map<string, any>();
    const module = await Test.createTestingModule({
      providers: [
        UserHookTools,
        HookTools,
        HarnessTools,
        AgencyVersionTools,
        { provide: ToolRegistryAdapter, useValue: { register: (name: string, tool: any) => registered.set(name, tool) } },
        ...[
          HookConfigurationService,
          GetOrCreateDefaultUserSettingsUseCase,
          ProjectHarnessService,
          QueryAgencyByIdUseCase,
          QueryAgentByIdUseCase,
          AgencyVersionRepository,
        ].map((provide) => ({ provide, useValue: {} })),
      ],
    }).compile();
    try {
      for (const token of [UserHookTools, HookTools, HarnessTools, AgencyVersionTools]) module.get(token).registerAll();
      expect(registered.size).toBe(19);
      expect([...registered.values()].every((tool) => typeof tool.execute === 'function')).toBe(true);
    } finally {
      await module.close();
    }
  });
});
