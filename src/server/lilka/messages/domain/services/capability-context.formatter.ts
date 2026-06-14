import type { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';

export type SkillMetadataSource = {
  name: string;
  description: string;
  files?: Array<{ path: string }>;
};

export function formatDirectSkillMetadata(skills: SkillMetadataSource[]): string {
  if (!skills.length) return '';

  const blocks = skills.map((skill) => {
    const filePaths = (skill.files ?? []).map((file) => file.path).filter(Boolean);
    const filesLine = filePaths.length > 0 ? `Arquivos: ${filePaths.join(', ')}` : '';

    return [`## ${skill.name}`, skill.description, filesLine].filter(Boolean).join('\n');
  });

  return ['Skills disponíveis neste agente:', ...blocks].join('\n\n');
}

export function formatDirectToolMetadata(permissions: ToolCallPermissionEntity[]): string {
  const tools = permissions.filter((p) => p.kind === ToolCallPermissionKind.TOOL && p.tool).map((p) => p.tool!);

  if (!tools.length) return '';

  const blocks = tools.map((tool) => {
    return `### ${tool.name}\n${tool.description}`;
  });

  return ['Ferramentas operacionais disponíveis:', ...blocks].join('\n\n');
}

export function formatDirectMcpMetadata(permissions: ToolCallPermissionEntity[]): string {
  const mcps = permissions.filter((p) => p.kind === ToolCallPermissionKind.MCP && p.mcp).map((p) => p.mcp!);

  if (!mcps.length) return '';

  const blocks = mcps.map((mcp) => {
    const toolsInfo = (mcp.tools ?? []).map((t) => `- ${t.name}: ${t.description}`).join('\n');
    return `### MCP: ${mcp.name}\n${toolsInfo || 'Sem ferramentas disponíveis.'}`;
  });

  return ['Servidores MCP disponíveis:', ...blocks].join('\n\n');
}
