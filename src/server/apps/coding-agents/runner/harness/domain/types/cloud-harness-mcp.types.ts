import { z } from 'zod';
import { McpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';

const RefSchema = z.string().min(1).max(512);

export const CloudHarnessMcpToolSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(20_000).default(''),
  parametersSchema: z.record(z.string(), z.unknown()).optional(),
});

export const CloudHarnessMcpDocumentSchema = z
  .object({
    ref: RefSchema,
    name: z.string().min(1).max(200),
    transport: z.enum(McpTransport).default(McpTransport.STDIO),
    command: z.string().min(1).max(512).optional(),
    args: z.array(z.string().max(1024)).max(128).default([]),
    url: z.string().url().max(2048).optional(),
    envBindings: z.record(z.string().max(128), z.string().max(128)).default({}),
    tools: z.array(CloudHarnessMcpToolSchema).max(5_000).default([]),
  })
  .strict();

export type CloudHarnessMcpDocument = z.infer<typeof CloudHarnessMcpDocumentSchema>;

export type CloudHarnessMcpDiscoveredTool = {
  mcpRef: string;
  mcpName: string;
  name: string;
  description: string;
  parametersSchema: Record<string, unknown>;
};

export type CloudHarnessMcpRegistrySnapshot = {
  mcps: Map<string, CloudHarnessMcpDocument>;
  agentMcpRefs: Map<string, string[]>;
};

export function cloudHarnessMcpToolName(mcpRef: string, toolName: string): string {
  return `mcp:${mcpRef}:${toolName}`;
}
