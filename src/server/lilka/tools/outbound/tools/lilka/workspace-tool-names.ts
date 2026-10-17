import { AGENCY_WORKSPACE_TOOL_NAMES } from './agency.tools';
import { AGENCY_VERSION_WORKSPACE_TOOL_NAMES } from './agency-version.tools';
import { AGENT_WORKSPACE_TOOL_NAMES } from './agent.tools';
import { AGENT_MIGRATION_WORKSPACE_TOOL_NAMES } from './agent-migration.tools';
import { COMMAND_WORKSPACE_TOOL_NAMES } from './command.tools';
import { CONVERSATION_WORKSPACE_TOOL_NAMES } from './conversation.tools';
import { HARNESS_WORKSPACE_TOOL_NAMES } from './harness.tools';
import { HOOK_WORKSPACE_TOOL_NAMES } from './hook.tools';
import { IMPROVEMENT_WORKSPACE_TOOL_NAMES } from './improvement.tools';
import { MCP_WORKSPACE_TOOL_NAMES } from './mcp.tools';
import { MEMORY_WORKSPACE_TOOL_NAMES } from './memory.tools';
import { MODEL_WORKSPACE_TOOL_NAMES } from './model.tools';
import { NOTIFICATION_WORKSPACE_TOOL_NAMES } from './notification.tools';
import { PROJECT_WORKSPACE_TOOL_NAMES } from './project.tools';
import { REMOTE_ADMINISTRATION_TOOL_NAMES } from './remote-administration.tools';
import { SCHEDULE_WORKSPACE_TOOL_NAMES } from './schedule.tools';
import { SKILL_WORKSPACE_TOOL_NAMES } from './skill.tools';
import { STEP_WORKSPACE_TOOL_NAMES } from './step.tools';
import { TASK_WORKSPACE_TOOL_NAMES } from './task.tools';
import { TRIGGER_WORKSPACE_TOOL_NAMES } from './trigger.tools';
import { USER_HOOK_TOOL_NAMES } from './user-hook.tools';
import { VALIDATION_WORKSPACE_TOOL_NAMES } from './validation.tools';

export const WORKSPACE_TOOL_NAMES = [
  ...REMOTE_ADMINISTRATION_TOOL_NAMES,
  ...USER_HOOK_TOOL_NAMES,
  ...HARNESS_WORKSPACE_TOOL_NAMES,
  ...AGENCY_VERSION_WORKSPACE_TOOL_NAMES,
  ...HOOK_WORKSPACE_TOOL_NAMES,
  ...AGENCY_WORKSPACE_TOOL_NAMES,
  ...AGENT_MIGRATION_WORKSPACE_TOOL_NAMES,
  ...AGENT_WORKSPACE_TOOL_NAMES,
  ...MODEL_WORKSPACE_TOOL_NAMES,
  ...PROJECT_WORKSPACE_TOOL_NAMES,
  ...STEP_WORKSPACE_TOOL_NAMES,
  ...COMMAND_WORKSPACE_TOOL_NAMES,
  ...SKILL_WORKSPACE_TOOL_NAMES,
  ...MCP_WORKSPACE_TOOL_NAMES,
  ...MEMORY_WORKSPACE_TOOL_NAMES,
  ...NOTIFICATION_WORKSPACE_TOOL_NAMES,
  ...TRIGGER_WORKSPACE_TOOL_NAMES,
  ...SCHEDULE_WORKSPACE_TOOL_NAMES,
  ...TASK_WORKSPACE_TOOL_NAMES,
  ...CONVERSATION_WORKSPACE_TOOL_NAMES,
  ...IMPROVEMENT_WORKSPACE_TOOL_NAMES,
  ...VALIDATION_WORKSPACE_TOOL_NAMES,
] as const;
