import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CreateSkillUseCase } from '../../domain/use-cases/create-skill.use-case';
import { CreateSkillFileUseCase } from '../../domain/use-cases/create-skill-file.use-case';
import { QuerySkillByNameUseCase } from '../../domain/use-cases/query-skill-by-name.use-case';
import { UpdateSkillUseCase } from '../../domain/use-cases/update-skill.use-case';
import { UpdateSkillFileUseCase } from '../../domain/use-cases/update-skill-file.use-case';
import { RECORDING_ANALYSIS_SKILL_CONTENT } from './recording-analysis-skill.content';

type CoreSkillDefinition = {
  name: string;
  description: string;
  content: string;
};

export const CORE_SKILL_DEFINITIONS: CoreSkillDefinition[] = [
  {
    name: 'Lilka Memory Expert',
    description:
      'Operational guide for Lilka memory work: scoped granular memories, principal profiles, extraction judgment, consolidation, conflict handling, and safe memory-tool usage.',
    content: [
      '# Lilka Memory Expert',
      '',
      'Use this skill when the task involves Lilka memories, memory profiles, memory extraction, memory consolidation, or deciding what should be remembered after a conversation.',
      '',
      '## Mental Model',
      '',
      'Lilka has two complementary memory layers:',
      '',
      '- Granular memories are searchable MemPalace records. They capture durable facts, decisions, corrections, source handles, and user preferences as precise entries.',
      '- Principal memory profiles are compact prompt addenda. They contain only high-signal directives that should shape future agent behavior for a user, project, agency, or agent scope.',
      '',
      'Granular memories are not a chat archive. They should help future agents behave better, avoid repeated mistakes, choose the right source of truth, or preserve important technical context.',
      '',
      '## Scope Rules',
      '',
      'Choose the narrowest useful scope, then replicate upward only when the lesson has broader value:',
      '',
      '- user/global: stable preferences, operating style, validation expectations, source-of-truth habits, communication language, durable cross-project rules.',
      '- project: repository paths, commands, architecture, local conventions, live setup, known blockers, validation commands, project-specific decisions.',
      '- agency: workflow step behavior, quality gate rules, handoff expectations, retry loops, output contracts, recurring execution failures inside that agency.',
      '- agent: persona-specific corrections, tool-use habits, response style, prompt weaknesses, or execution lessons that should follow that agent.',
      '',
      'A project memory should not read like a user preference. An agent memory should not read like a general architecture rule. Scope-specific wording matters.',
      '',
      '## Extraction Standard',
      '',
      'Store a memory only when it is durable, actionable, and likely to change future behavior. Prefer exact handles over abstractions: file paths, symbols, routes, command flags, error strings, IDs, environment names, and validation results.',
      '',
      'Good memory: "In /Users/caleul/Documents/Work/Projects/lilka, CreateAgentUseCase and UpdateAgentUseCase are the durable normalization seams for agent capability persistence; do not enforce ACP capability behavior only in UI."',
      '',
      'Weak memory: "The user cares about agents."',
      '',
      'Skip memories that are temporary, obvious from the current files, low-impact, secret-bearing, or only useful for the current turn.',
      '',
      '## Tool Usage',
      '',
      '- query_memories: search before creating or updating, especially for repeated topics. Use scope filters when the active scope is known.',
      '- create_contextual_memories: preferred for post-conversation extraction because it can fan out one lesson across active user, project, agency, and agent scopes with scope-specific wording.',
      '- create_memory: use for one explicit granular entry when fan-out is not needed.',
      '- update_memory: use when an existing memory is close but stale, incomplete, or missing a concrete handle.',
      '- delete_memory: use sparingly for clearly wrong, duplicated, or dangerous entries.',
      '- query_memory_profiles: inspect principal profiles before changing them.',
      '- update_memory_profile: update only high-confidence, high-impact profile guidance. Profiles are injected into prompts, so keep them compact and directive.',
      '',
      '## Consolidation Rules',
      '',
      'When consolidating, group granular memories by recurring behavior, validated project convention, workflow rule, source-of-truth preference, or repeated failure. Promote only recurring or explicit guidance into principal profiles.',
      '',
      'A principal profile should read like operating instructions, not like a timeline. It should say how future agents should behave, what sources to trust, what boundaries to preserve, and what pitfalls to avoid.',
      '',
      '## Conflict Handling',
      '',
      '- Prefer the newest explicit user instruction over older inferred behavior.',
      '- Preserve context boundaries when two memories are both true in different scopes.',
      '- Update or deactivate stale memories instead of leaving contradictions.',
      '- Never store secrets, tokens, credentials, private keys, or full sensitive values.',
      '',
      '## Output Expectations',
      '',
      'When reporting memory work, state what was created, updated, skipped, and why. Include scope names and IDs when available. Do not claim a principal profile was updated unless update_memory_profile actually ran.',
    ].join('\n'),
  },
  {
    name: 'Lilka Agent & Agency Architect',
    description:
      'Design guide for creating high-quality Lilka agents, assigning tools, building executable agencies, defining steps, quality gates, handoffs, and reusable orchestration patterns.',
    content: [
      '# Lilka Agent & Agency Architect',
      '',
      'Use this skill when designing or modifying Lilka agents, agencies, steps, sub-agencies, quality gates, or multi-agent workflows.',
      '',
      '## Core Objects',
      '',
      '- Agent: the persona and decision policy. It should define role, responsibility, boundaries, tool usage, output format, and quality criteria.',
      '- Tool permission: a concrete operational capability granted to an agent. Tools should be narrow and justified by the agent role.',
      '- Skill: reusable procedural knowledge. Put repeatable how-to instructions in skills, not bloated agent prompts.',
      '- Agency: an executable workflow made of ordered steps. An agency without steps is incomplete.',
      '- Step: one execution stage. It should have a clear name, order, owner agent or sub-agency, input expectations, output contract, and optional quality behavior.',
      '- Conditional step: a reviewer step that validates output and can loop execution back to an earlier step through allowedNextStepIds with maxRetries.',
      '',
      '## Agent Design',
      '',
      'Before creating a new agent, inspect existing agents and tools:',
      '',
      '1. Use list_agents to avoid duplicates.',
      '2. Use list_tools when the agent needs operational capabilities.',
      '3. Use list_models when the agent needs a specific model capability.',
      '4. Grant only the toolIds that match the agent role.',
      '',
      'A strong agent systemPrompt includes:',
      '',
      '- role: what the agent is responsible for',
      '- scope: what it should not do',
      '- tool policy: when to inspect, when to write, when to avoid destructive tools',
      '- output format: expected sections or data shape',
      '- quality bar: validation, evidence, or review expectations',
      '- escalation: when to ask a focused question or report a blocker',
      '',
      'Bad prompt: "You are a code expert."',
      '',
      'Good prompt: "You are a Repository Validation Agent. Inspect the relevant source and tests before suggesting changes, prefer read-only commands first, run the narrowest validation command that proves the change, and return file paths plus exact commands executed. Do not modify unrelated files."',
      '',
      '## Agency Design',
      '',
      'Create the whole executable structure, not just the container:',
      '',
      '1. Define the workflow goal and final output.',
      '2. Reuse existing agents when their role matches.',
      '3. Create missing specialized agents with focused tool permissions.',
      '4. Create the agency with a clear description and outputPath.',
      '5. Create steps in order starting at 0.',
      '6. Add parallel branches only when tasks are independent.',
      '7. Add quality gates when outputs need explicit review or iteration.',
      '',
      'Every step should answer: what goes in, who owns it, what comes out, and how the next step can consume the result.',
      '',
      '## Quality Gates',
      '',
      'Use quality gates for review loops, not as generic status checks. A quality gate should have:',
      '',
      '- a reviewer agent with the right expertise',
      '- criteria in the step description',
      '- allowedNextStepKeys pointing to the step that should be repeated',
      '- maxRetries to prevent infinite loops',
      '',
      'Example: Implementation -> Test Run -> Quality Gate. If tests fail, return to Implementation with maxRetries=2.',
      '',
      '## Tool Assignment',
      '',
      'Do not give every agent every tool. Grant tools according to the agent role:',
      '',
      '- research agents usually need read/search/web or MCP tools, not destructive file writes',
      '- implementers need file read/write and validation commands',
      '- reviewers often need read-only file, git, and test execution tools',
      '- orchestration agents need subagent and workspace-management tools',
      '',
      'When creating an agent through create_agent, pass toolIds discovered with list_tools and describe allowed tool behavior in the systemPrompt.',
      '',
      '## Modification Rules',
      '',
      'Never modify an agency blindly. First list_agencies, list_steps, and list_agents. Preserve useful existing step IDs and order unless the requested change requires restructuring. Summarize exactly which agency, steps, agents, and tool permissions changed.',
    ].join('\n'),
  },
  {
    name: 'Lilka Workspace Manager',
    description:
      'Operational guide for managing Lilka projects, commands, tools, skills, models, MCPs, permissions, and safe workspace changes with source-of-truth inspection.',
    content: [
      '# Lilka Workspace Manager',
      '',
      'Use this skill when managing Lilka workspace resources: projects, commands, tools, skills, MCP servers, models, and agent capability permissions.',
      '',
      '## Source-of-Truth First',
      '',
      'Always inspect current state before creating or changing resources. Use list tools first, preserve returned IDs, and avoid duplicate resources unless the user explicitly asks for a new one.',
      '',
      'Recommended discovery order:',
      '',
      '- list_projects for project containers and linked capabilities',
      '- list_agents for existing personas',
      '- list_tools for assignable operational tools and their schemas',
      '- list_skills for installed reusable instruction packages',
      '- list_models for LLM availability and tool support',
      '- list_mcps for external integrations and discovered MCP tools',
      '',
      '## Projects',
      '',
      'Projects define technical context boundaries. Use projects to keep conversations, memories, linked agents, and linked agencies scoped to a workstream. Do not merge unrelated workstreams into one project just because they share a user.',
      '',
      '## Tools and Permissions',
      '',
      'Tools are executable capabilities. Agents can only use tools they have permission to access. When creating or updating an agent:',
      '',
      '1. Use list_tools with a focused query.',
      '2. Select the smallest relevant tool set.',
      '3. Pass selected toolIds to create_agent when creating the agent.',
      '4. Describe allowed tool behavior in the agent systemPrompt.',
      '',
      'Broad tools such as shell execution, file writes, HTTP requests, and deletion tools require explicit behavioral constraints in the agent prompt.',
      '',
      '## Skills',
      '',
      'Skills are reusable procedural instruction packages. Create or improve a skill when a workflow is repeatable, technical, or likely to recur across agents. Keep agent prompts focused on identity and boundaries; put detailed procedures in skills.',
      '',
      'A useful SKILL.md includes trigger conditions, source-of-truth order, exact workflow steps, validation requirements, edge cases, and output expectations.',
      '',
      '## Commands',
      '',
      'Commands are reusable prompt templates. Use commands for common user-facing shortcuts that inject input into a stable prompt pattern. Commands should not replace skills when the behavior needs deep procedural guidance.',
      '',
      '## MCP Servers',
      '',
      'MCP servers extend Lilka with external tools and systems. Create MCP configurations carefully, connect them to discover tools, and inspect discovered capabilities before granting access. Do not put secrets in visible summaries.',
      '',
      '## Models',
      '',
      'Use list_models before assigning modelId. Prefer models with tool support for tool-using agents, larger context windows for repository or document tasks, and lower temperature for validators or structured output agents.',
      '',
      '## Safe Change Protocol',
      '',
      '- Inspect existing resources before create/update/delete.',
      '- Use explicit IDs from list calls.',
      '- Keep changes scoped to the requested surface.',
      '- Summarize changed resource names and IDs.',
      '- Report incomplete work or failed tool calls precisely.',
      '- Avoid destructive actions unless requested or clearly necessary.',
    ].join('\n'),
  },
  {
    name: 'Análise de Gravações com FFmpeg e Whisper',
    description:
      'Skill completa para analisar gravações de tela/áudio: extração de frames com ffmpeg, transcrição local com Whisper, análise espectral de áudio, e síntese de relatório multimídia.',
    content: RECORDING_ANALYSIS_SKILL_CONTENT,
  },
];

@Injectable()
export class CoreSkillsSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(CoreSkillsSeed.name)
    private readonly logger: PinoLogger,
    private readonly createSkillUseCase: CreateSkillUseCase,
    private readonly updateSkillUseCase: UpdateSkillUseCase,
    private readonly createSkillFileUseCase: CreateSkillFileUseCase,
    private readonly updateSkillFileUseCase: UpdateSkillFileUseCase,
    private readonly querySkillByNameUseCase: QuerySkillByNameUseCase,
  ) {}

  async onApplicationBootstrap() {
    for (const definition of CORE_SKILL_DEFINITIONS) {
      await this.upsertCoreSkill(definition);
    }
  }

  private async upsertCoreSkill(definition: CoreSkillDefinition): Promise<void> {
    const existing = await this.querySkillByNameUseCase.execute(definition.name);
    if (!existing) {
      this.logger.info(`Seeding skill: ${definition.name}`);
      const [, error] = await this.createSkillUseCase.execute({
        name: definition.name,
        description: definition.description,
        content: definition.content,
      });
      if (error) throw error;
      return;
    }

    if (existing.description !== definition.description || existing.promptTemplate !== definition.content) {
      const [, error] = await this.updateSkillUseCase.execute({
        id: existing.id,
        description: definition.description,
        promptTemplate: definition.content,
      });
      if (error) throw error;
    }

    const skillFile = existing.files?.find((file) => file.path === 'SKILL.md');
    if (!skillFile) {
      await this.createSkillFileUseCase.execute({
        skillId: existing.id,
        path: 'SKILL.md',
        content: definition.content,
      });
      return;
    }

    if (skillFile.content !== definition.content) {
      await this.updateSkillFileUseCase.execute({
        id: skillFile.id,
        content: definition.content,
      });
    }
  }
}
