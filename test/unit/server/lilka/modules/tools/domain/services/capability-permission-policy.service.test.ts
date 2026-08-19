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

  for (const name of ['check_process', 'await_process', 'search_skills', 'read_skill', 'search_tools', 'execute_tool']) {
    it(`rejects automatic capability ${name}`, async () => {
      await expect(policy(name).assertSelectable([{ kind: ToolCallPermissionKind.TOOL, toolId: ID }])).rejects.toBeInstanceOf(BadRequestException);
    });
  }

  it('rejects runtime instruction rows even when persisted', async () => {
    await expect(
      policy('progressive_tools_instruction', 'instruction').assertSelectable([{ kind: ToolCallPermissionKind.TOOL, toolId: ID }]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
