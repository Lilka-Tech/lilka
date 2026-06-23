import { AGENCY_WORKSPACE_TOOL_NAMES } from './agency.tools';
import { AGENT_WORKSPACE_TOOL_NAMES } from './agent.tools';
import { COMMAND_WORKSPACE_TOOL_NAMES } from './command.tools';
import { CONVERSATION_WORKSPACE_TOOL_NAMES } from './conversation.tools';
import { IMPROVEMENT_WORKSPACE_TOOL_NAMES } from './improvement.tools';
import { MCP_WORKSPACE_TOOL_NAMES } from './mcp.tools';
import { MODEL_WORKSPACE_TOOL_NAMES } from './model.tools';
import { PROJECT_WORKSPACE_TOOL_NAMES } from './project.tools';
import { SKILL_WORKSPACE_TOOL_NAMES } from './skill.tools';
import { STEP_WORKSPACE_TOOL_NAMES } from './step.tools';
import { TASK_WORKSPACE_TOOL_NAMES } from './task.tools';
import { TRIGGER_WORKSPACE_TOOL_NAMES } from './trigger.tools';

export const WORKSPACE_TOOL_NAMES = [
  ...AGENCY_WORKSPACE_TOOL_NAMES,
  ...AGENT_WORKSPACE_TOOL_NAMES,
  ...MODEL_WORKSPACE_TOOL_NAMES,
  ...PROJECT_WORKSPACE_TOOL_NAMES,
  ...STEP_WORKSPACE_TOOL_NAMES,
  ...COMMAND_WORKSPACE_TOOL_NAMES,
  ...SKILL_WORKSPACE_TOOL_NAMES,
  ...MCP_WORKSPACE_TOOL_NAMES,
  ...TRIGGER_WORKSPACE_TOOL_NAMES,
  ...TASK_WORKSPACE_TOOL_NAMES,
  ...CONVERSATION_WORKSPACE_TOOL_NAMES,
  ...IMPROVEMENT_WORKSPACE_TOOL_NAMES,
] as const;
