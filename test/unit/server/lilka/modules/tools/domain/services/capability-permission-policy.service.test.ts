import { describe, expect, it } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import type { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import type { ToolRepository } from '@/server/lilka/tools/domain/repositories/tool.repository';
import { CapabilityPermissionPolicyService } from '@/server/lilka/tools/domain/services/capability-permission-policy.service';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

const ID = '00000000-0000-4000-8000-000000000002';

function policy(name: string, dbSource?: 'instruction') {
  const tools = { findById: async () => ({ id: ID, name }) } as unknown as ToolRepository;
  const registry = {
    get: () => ({ name, description: name, group: 'test', parametersSchema: { type: 'object' }, dbSource }),
  } as unknown as ToolRegistryContract;
  return new CapabilityPermissionPolicyService(tools, registry);
}

describe('CapabilityPermissionPolicyService', () => {
  it('accepts ordinary registered tool permissions', async () => {
    await expect(policy('read_file').assertSelectable([{ kind: ToolCallPermissionKind.TOOL, toolId: ID }])).resolves.toBeUndefined();
  });

  for (const name of ['spawn_subagent', 'spawn_subagent_team', 'submit_result']) {
    it(`accepts permission-backed subagent capability ${name}`, async () => {
      await expect(policy(name).assertSelectable([{ kind: ToolCallPermissionKind.TOOL, toolId: ID }])).resolves.toBeUndefined();
    });
  }

  for (const name of [
    'check_process',
    'await_process',
    'search_skills',
    'read_skill',
    'list_tools',
    'search_tools',
    'execute_tools',
    'execute_tool',
    'execute',
  ]) {
    it(`rejects automatic capability ${name}`, async () => {
      await expect(policy(name).assertSelectable([{ kind: ToolCallPermissionKind.TOOL, toolId: ID }])).rejects.toBeInstanceOf(BadRequestException);
    });
  }

  it('rejects runtime instruction rows even when persisted', async () => {
    await expect(
      policy('progressive_tools_instruction', 'instruction').assertSelectable([{ kind: ToolCallPermissionKind.TOOL, toolId: ID }]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts only ready custom tools from the same project', async () => {
    let status = 'ready';
    const tools = {
      findById: async () => ({
        id: ID,
        name: 'local-tool',
        kind: 'custom',
        projectId: 'project-a',
        executor: { type: 'command', command: 'true' },
        runtimeName: 'local_tool',
        status,
      }),
    } as unknown as ToolRepository;
    const service = new CapabilityPermissionPolicyService(tools, { get: () => undefined } as unknown as ToolRegistryContract);
    const permission = [{ kind: ToolCallPermissionKind.TOOL, toolId: ID }];

    await expect(service.assertSelectable(permission, 'project-a')).resolves.toBeUndefined();
    await expect(service.assertSelectable(permission, 'project-b')).rejects.toThrow('belongs to another project');
    status = 'review-required';
    await expect(service.assertSelectable(permission, 'project-a')).rejects.toThrow('not ready for association');
  });

  it('allows global and same-project skills but rejects another project', async () => {
    const skills = new Map([
      ['00000000-0000-4000-8000-000000000011', { id: '00000000-0000-4000-8000-000000000011', name: 'Global', originProjectId: null }],
      ['00000000-0000-4000-8000-000000000012', { id: '00000000-0000-4000-8000-000000000012', name: 'Local', originProjectId: 'project-a' }],
    ]);
    const dataSource = { getRepository: () => ({ findOneBy: async ({ id }: { id: string }) => skills.get(id) ?? null }) };
    const service = new CapabilityPermissionPolicyService({} as never, {} as never, undefined, dataSource as never);

    await expect(
      service.assertSelectable([{ kind: ToolCallPermissionKind.SKILL, skillId: '00000000-0000-4000-8000-000000000011' }], 'project-b'),
    ).resolves.toBeUndefined();
    await expect(
      service.assertSelectable([{ kind: ToolCallPermissionKind.SKILL, skillId: '00000000-0000-4000-8000-000000000012' }], 'project-a'),
    ).resolves.toBeUndefined();
    await expect(
      service.assertSelectable([{ kind: ToolCallPermissionKind.SKILL, skillId: '00000000-0000-4000-8000-000000000012' }], 'project-b'),
    ).rejects.toThrow('belongs to another project');
  });
});

it('rejects a legacy ready row when its actual revision lacks approval', async () => {
  const tools = {
    findById: async () => ({ id: ID, name: 'owned', kind: 'custom', projectId: 'project-a', executor: {}, runtimeName: 'owned_runtime', status: 'ready' }),
  } as any;
  const service = new CapabilityPermissionPolicyService(
    tools,
    {} as any,
    { readiness: async () => ({ available: false, reason: 'A revisão atual precisa de aprovação de capacidades.' }) } as any,
  );
  await expect(service.assertSelectable([{ kind: ToolCallPermissionKind.TOOL, toolId: ID }], 'project-a')).rejects.toThrow('aprovação');
});
