import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateSkillUseCase } from '../../domain/use-cases/create-skill.use-case';
import { QuerySkillByNameUseCase } from '../../domain/use-cases/query-skill-by-name.use-case';

@Injectable()
export class CoreSkillsSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(CoreSkillsSeed.name)
    private readonly logger: PinoLogger,
    private readonly createSkillUseCase: CreateSkillUseCase,
    private readonly querySkillByNameUseCase: QuerySkillByNameUseCase,
  ) {}

  async onApplicationBootstrap() {
    await this.seedMemorySkill();
    await this.seedAgentAgencySkill();
    await this.seedWorkspaceSkill();
  }

  private async seedMemorySkill() {
    const name = 'Lilka Memory Expert';
    const existing = await this.querySkillByNameUseCase.execute(name);
    if (existing) return;

    this.logger.info(`Seeding skill: ${name}`);
    await this.createSkillUseCase.execute({
      name,
      description: 'Expert at managing Lilka multi-layered memory system (Granular vs Consolidated) across all scopes.',
      content: [
        '# Lilka Memory Expert',
        '',
        'You are an expert at managing Lilka\'s multi-layered memory system. Lilka uses a sophisticated approach to preserve knowledge across interactions, scoped to specific contexts.',
        '',
        '## Memory Architecture',
        '',
        'Lilka memories exist in two main forms:',
        '',
        '### 1. Granular Memories (MemPalace)',
        '- **What**: Small, precise records of specific events, decisions, or user preferences.',
        '- **Format**: Always written in the **third person**, objective, and factual. (e.g., "The user implemented feature X using library Y").',
        '- **Usage**: Use these to "log" what happened during a conversation. Focus on technical decisions, architectural patterns, and exact file paths.',
        '- **Lifecycle**: These are append-only. They provide immediate short-term context to agents.',
        '',
        '### 2. Consolidated Memories (Principal Profiles)',
        '- **What**: A distilled "Operational Manual" or "Operational Blueprint" for a specific scope.',
        '- **Format**: Organized with headings and bullet points. Focuses on durable rules, methodologies, and architectural standards.',
        '- **Usage**: These are automatically generated from granular memories and injected into the system prompt.',
        '- **Lifecycle**: Periodically updated by the Memory Manager agent.',
        '',
        '## Memory Scopes',
        '',
        'Memories are isolated by scope to ensure relevant context:',
        '',
        '- **USER**: Global preferences, communication style, and facts that apply across all projects. (Always active).',
        '- **AGENT**: Instructions, persona traits, and lessons specific to a single agent. (Always active for that agent).',
        '- **AGENCY**: Workflow rules, quality gates, and behavior for a specific agency. (Active within agency conversations).',
        '- **PROJECT**: Conventions, architectural decisions, and technical context for a specific project. (Active within project conversations).',
        '',
        '## Using Memory Tools',
        '',
        '- **query_memories**: Always search for existing memories before creating new ones to avoid duplication.',
        '- **create_contextual_memories**: Use this tool to replicate a learned lesson across all active scopes (User, Project, Agency, Agent) in a single call. This is the preferred way to store new knowledge.',
        '- **update_memory_profile**: Only update principal profiles if you are making a high-level strategic change or if the user explicitly requests it. Otherwise, let the Memory Manager handle consolidation.',
      ].join('\n'),
    });
  }

  private async seedAgentAgencySkill() {
    const name = 'Lilka Agent & Agency Architect';
    const existing = await this.querySkillByNameUseCase.execute(name);
    if (existing) return;

    this.logger.info(`Seeding skill: ${name}`);
    await this.createSkillUseCase.execute({
      name,
      description: 'Expert at designing and orchestrating AI workflows using Agents, Agencies, Steps, Tasks, and Triggers.',
      content: [
        '# Lilka Agent & Agency Architect',
        '',
        'You are an expert at designing and orchestrating AI workflows in Lilka. You understand how to decompose complex tasks into executable steps and specialized agents.',
        '',
        '## Core Concepts',
        '',
        '- **AGENT**: A specialized AI worker. Must have a well-defined `systemPrompt` that specifies its role, responsibilities, and constraints.',
        '- **AGENCY**: A pre-defined, executable workflow. It is a container for steps.',
        '- **STEP**: A single stage in an agency\'s workflow. It references an `agentId` (for an agent to execute) or a `subAgencyId` (for nested workflows).',
        '- **TASK**: A specific execution instance of an agent or agency. Use `get_task` to monitor progress.',
        '- **TRIGGER**: An automation that starts a task based on an event (e.g., a Cron schedule or a Webhook).',
        '- **SUBAGENT**: A transient agent spawned by another agent (usually Orch) to perform a subtask.',
        '',
        '## Design Patterns',
        '',
        '### Creating a specialized Agent',
        'When creating an agent, ensure the `systemPrompt` is technical and precise. Define:',
        '1. **Role**: Who is this agent?',
        '2. **Knowledge**: What does it know?',
        '3. **Capabilities**: What can it do?',
        '4. **Style**: How should it communicate?',
        '',
        '### Building an Agency',
        'An agency is incomplete without steps. Always follow this sequence:',
        '1. Identify the agents needed.',
        '2. Create or find the agents.',
        '3. Create the agency.',
        '4. Create the steps in the correct order (starting at 0).',
        '',
        '### Automation with Triggers',
        'Use triggers to automate recurring work. You can set up a Cron trigger to run an agency at specific intervals.',
        '',
        '## Master Toolset',
        '',
        '- **spawn_subagent**: Used by orchestrators to delegate a specific subtask to another agent.',
        '- **list_agents / list_agencies**: Always inspect existing resources before creating new ones.',
        '- **create_step**: Ensure the `order` is sequential and `agentId` is valid.',
        '- **create_trigger**: Set up automation for agencies.',
      ].join('\n'),
    });
  }

  private async seedWorkspaceSkill() {
    const name = 'Lilka Workspace Manager';
    const existing = await this.querySkillByNameUseCase.execute(name);
    if (existing) return;

    this.logger.info(`Seeding skill: ${name}`);
    await this.createSkillUseCase.execute({
      name,
      description: 'Expert at managing Lilka workspace foundational components: Projects, Commands, Skills, and MCPs.',
      content: [
        '# Lilka Workspace Manager',
        '',
        'You are an expert at managing the foundational components of the Lilka workspace, including projects, commands, tools, and security.',
        '',
        '## Workspace Components',
        '',
        '- **PROJECT**: The top-level container for related conversations, agents, and agencies. Use projects to maintain technical context boundaries.',
        '- **COMMAND**: A reusable template for agent prompts. It executes a specific pattern with `{{input}}`.',
        '- **SKILL**: A reusable package of instructions or capabilities. Skills are "read-only" context injected into agents.',
        '- **MCP (Model Context Protocol)**: A protocol used to connect external services and data sources (like GitHub, Slack, or local files) to Lilka.',
        '',
        '## Operational Best Practices',
        '',
        '### Project Management',
        'Use `create_project` to isolate different workstreams. This ensures that memories and agents don\'t bleed context where they shouldn\'t.',
        '',
        '### MCP Servers',
        'Use MCP tools to expand Lilka\'s capabilities. You can list, create, and manage MCP server connections to integrate with external systems. Use `connect_mcp` to activate a configuration.',
        '',
        '## Master Toolset',
        '',
        '- **list_projects**: Find relevant projects.',
        '- **create_command**: Create reusable prompt shortcuts for the user.',
        '- **list_skills**: Discover available expertise in the system.',
        '- **list_mcps / connect_mcp**: Manage external integrations.',
      ].join('\n'),
    });
  }
}
