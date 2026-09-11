import { Injectable } from '@nestjs/common';
import type { CloudToolAdapter } from '@/server/api/cloud/domain/cloud-runtime';
import {
  cloudHarnessMcpToolName,
  type CloudHarnessMcpDiscoveredTool,
  type CloudHarnessMcpRegistrySnapshot,
} from '../types/cloud-harness-mcp.types';
import type { CloudHarnessMcpBridgeSession } from './cloud-harness-mcp.bridge';

@Injectable()
export class CloudHarnessMcpToolAdapterRegistry {
  buildForAgent(
    session: CloudHarnessMcpBridgeSession,
    registry: CloudHarnessMcpRegistrySnapshot,
    agentRef?: string,
  ): Map<string, CloudToolAdapter> {
    const allowedMcpRefs = agentRef ? registry.agentMcpRefs.get(agentRef) ?? [] : [];
    const tools = new Map<string, CloudToolAdapter>();
    for (const tool of session.listTools(allowedMcpRefs)) {
      const name = cloudHarnessMcpToolName(tool.mcpRef, tool.name);
      tools.set(name, {
        call: async (_toolName, input) => session.callTool(tool.mcpRef, tool.name, this.asRecord(input), undefined),
      });
    }
    tools.set('execute_mcp', {
      call: async (_toolName, input) => {
        const payload = this.asRecord(input);
        const mcpName = typeof payload.mcp === 'string' ? payload.mcp : typeof payload.name === 'string' ? payload.name : undefined;
        const toolName = typeof payload.tool === 'string' ? payload.tool : undefined;
        const args = this.asRecord(payload.arguments ?? payload.args ?? {});
        if (!mcpName || !toolName) throw new Error('execute_mcp requires mcp and tool');
        const mcpRef = this.resolveMcpRef(registry, allowedMcpRefs, mcpName);
        return session.callTool(mcpRef, toolName, args, undefined);
      },
    });
    tools.set('find_mcp', {
      call: async (_toolName, input) => {
        const payload = this.asRecord(input);
        const query = typeof payload.query === 'string' ? payload.query.trim().toLowerCase() : '';
        const includeSchema = payload.include_schema === true;
        return session
          .listTools(allowedMcpRefs)
          .filter((tool) => !query || `${tool.mcpName} ${tool.name} ${tool.description}`.toLowerCase().includes(query))
          .map((tool) => ({
            mcp: tool.mcpName,
            mcpRef: tool.mcpRef,
            name: tool.name,
            description: tool.description,
            ...(includeSchema ? { parametersSchema: tool.parametersSchema } : {}),
          }));
      },
    });
    return tools;
  }

  private resolveMcpRef(registry: CloudHarnessMcpRegistrySnapshot, allowedMcpRefs: string[], mcpName: string): string {
    const allowed = new Set(allowedMcpRefs);
    const matches = [...registry.mcps.values()].filter(
      (document) => (document.ref === mcpName || document.name === mcpName) && (!allowed.size || allowed.has(document.ref)),
    );
    if (matches.length !== 1) throw new Error(`MCP is not permitted or ambiguous: ${mcpName}`);
    return matches[0].ref;
  }

  private asRecord(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value as Record<string, unknown>;
  }
}

export function mergeCloudToolAdapters(...maps: Array<Map<string, CloudToolAdapter>>): Map<string, CloudToolAdapter> {
  const merged = new Map<string, CloudToolAdapter>();
  for (const map of maps) for (const [name, adapter] of map) merged.set(name, adapter);
  return merged;
}

export function listPermittedMcpTools(tools: CloudHarnessMcpDiscoveredTool[]): string[] {
  return tools.map((tool) => cloudHarnessMcpToolName(tool.mcpRef, tool.name)).sort();
}
