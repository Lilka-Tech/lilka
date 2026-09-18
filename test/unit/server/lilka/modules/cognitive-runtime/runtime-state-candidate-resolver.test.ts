import { describe, expect, test } from 'bun:test';
import {
  resolveMemoryCandidates,
  resolveSubagentCandidates,
} from '@/server/lilka/cognitive-runtime/application/services/runtime-state-candidate-resolver';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

describe('runtime-state-candidate-resolver', () => {
  test('resolveSubagentCandidates maps advisor permissions and dedupes by agent id', () => {
    const agentId = 'advisor-1' as never;
    const candidates = resolveSubagentCandidates({
      toolPermissions: [
        { kind: ToolCallPermissionKind.ADVISOR, advisorAgentId: agentId, advisorAgent: { name: 'Reviewer', description: 'Reviews code' } as never },
        { kind: ToolCallPermissionKind.ADVISOR, advisorAgentId: agentId, advisorAgent: { name: 'Reviewer duplicate' } as never },
        { kind: ToolCallPermissionKind.TOOL, advisorAgentId: null, advisorAgent: undefined },
      ],
    });

    expect(candidates).toEqual([{ agentId, name: 'Reviewer', description: 'Reviews code' }]);
  });

  test('resolveMemoryCandidates exposes USER/PROJECT when memory injection is enabled', () => {
    expect(
      resolveMemoryCandidates({
        injectMemory: true,
        projectId: 'project-1',
        memoryContext: { userMemory: { scopeType: 'USER' as never, scopeId: 'user-1', profile: null, entries: [] } },
        conversationId: 'conv-1',
      }).map((item) => item.scope),
    ).toEqual(['USER', 'PROJECT', 'SESSION']);
  });

  test('resolveMemoryCandidates omits USER/PROJECT when memory injection is disabled', () => {
    expect(
      resolveMemoryCandidates({
        injectMemory: false,
        projectId: 'project-1',
        agencyId: 'agency-1',
      }).map((item) => item.scope),
    ).toEqual(['AGENCY']);
  });
});
