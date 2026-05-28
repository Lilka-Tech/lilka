import type { ToolDefinition } from '@server/lilka/tools/domain/types/tool.types';
import { agencyTools } from './agency.tools';
import { agencyCrudTools } from './agency-crud.tools';
import { mcpTools } from './mcp.tools';
import { projectTools } from './project.tools';
import { skillTools } from './skill.tools';
import { taskTools } from './task.tools';
import { triggerTools } from './trigger.tools';

export const WorkspaceToolSchemas: Record<string, Omit<ToolDefinition, 'execute'>> = {
  ...agencyTools,
  ...agencyCrudTools,
  ...skillTools,
  ...mcpTools,
  ...triggerTools,
  ...taskTools,
  ...projectTools,
};
