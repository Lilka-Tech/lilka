import { describe, expect, it } from 'bun:test';
import { AgentCapabilityResolverService } from '@/server/lilka/messages/domain/services/agent-capability-resolver.service';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

const createService = (toolCallPermissions: unknown[]) => {
  const agentRepository = {
    findAgentById: async () => ({ id: 'agent-1', toolCallPermissions }),
  };
  return new AgentCapabilityResolverService(agentRepository as any);
};

describe('AgentCapabilityResolverService.hasGithubPrCapableMcp', () => {
  it('returns false for an agent with no MCPs', async () => {
    const service = createService([]);
    expect(await service.hasGithubPrCapableMcp('agent-1' as any)).toBe(false);
  });

  it('returns false for an agent whose MCP is unrelated to GitHub', async () => {
    const service = createService([
      {
        kind: ToolCallPermissionKind.MCP,
        mcp: { name: 'Slack', tools: [{ name: 'send_message', description: 'Send a Slack message' }] },
      },
    ]);
    expect(await service.hasGithubPrCapableMcp('agent-1' as any)).toBe(false);
  });

  it('returns true when the MCP tools include a pull-request-capable tool', async () => {
    const service = createService([
      {
        kind: ToolCallPermissionKind.MCP,
        mcp: { name: 'Some MCP', tools: [{ name: 'create_pull_request', description: 'Creates a pull request' }] },
      },
    ]);
    expect(await service.hasGithubPrCapableMcp('agent-1' as any)).toBe(true);
  });

  it('falls back to the MCP name when tools are not loaded', async () => {
    const service = createService([
      {
        kind: ToolCallPermissionKind.MCP,
        mcp: { name: 'GitHub', tools: [] },
      },
    ]);
    expect(await service.hasGithubPrCapableMcp('agent-1' as any)).toBe(true);
  });

  it('ignores non-MCP tool-call permissions', async () => {
    const service = createService([
      { kind: ToolCallPermissionKind.TOOL, tool: { name: 'file_read' } },
      { kind: ToolCallPermissionKind.SKILL, skill: {} },
    ]);
    expect(await service.hasGithubPrCapableMcp('agent-1' as any)).toBe(false);
  });
});
