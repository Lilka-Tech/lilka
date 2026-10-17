import 'reflect-metadata';
import { describe, expect, it } from 'bun:test';
import { HookConfigurationService } from '@/server/lilka/hooks/inbound/hook-configuration.service';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import { UserHookTools } from '@/server/lilka/tools/outbound/tools/lilka/user-hook.tools';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';

describe('UserHookTools capability contract', () => {
  it('retains runtime DI tokens and rejects absent identity before reading hooks', async () => {
    expect(
      Reflect.getMetadata('self:paramtypes', UserHookTools)
        .sort((a: { index: number }, b: { index: number }) => a.index - b.index)
        .map((value: { param: unknown }) => value.param),
    ).toEqual([ToolRegistryAdapter, HookConfigurationService, GetOrCreateDefaultUserSettingsUseCase]);
    let tool: ToolDefinition | undefined;
    new UserHookTools(
      {
        register: (_: string, value: ToolDefinition) => {
          tool = value;
        },
      } as never,
      {} as never,
      { execute: async () => ({}) } as never,
    ).registerAll();
    expect(tool?.readOnly).toBe(false);
    await expect(tool!.execute!({ operation: 'list' })).rejects.toThrow('AUTHENTICATION_REQUIRED');
    await expect(tool!.execute!({ operation: 'execute' })).rejects.toThrow();
  });
});
