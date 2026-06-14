import { Injectable } from '@nestjs/common';
import { jsonSchema, type ToolSet, tool } from 'ai';
import { ImprovementTargetType } from '@/server/shared/enums/improvements/improvement-target-type.enum';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { EvaluatorContextContract } from '../../domain/contracts/evaluator-context.contract';
import { SignalEvaluationToolSetContract, type SubmittedProposal } from '../../domain/contracts/signal-evaluation-tool-set.contract';
import { ImprovementRepository } from '../../domain/repositories/improvement.repository';
import { CreateImprovementProposalUseCase } from '../../domain/use-cases/create-improvement-proposal.use-case';
import { SIGNAL_EVALUATION_HARNESS_VERSION } from '../seed/signal-evaluation-harness.prompt';

@Injectable()
export class SignalEvaluationToolSetAdapter implements SignalEvaluationToolSetContract {
  constructor(
    private readonly context: EvaluatorContextContract,
    private readonly repository: ImprovementRepository,
    private readonly createProposalUseCase: CreateImprovementProposalUseCase,
  ) {}

  build(scopeType: MemoryScopeType, scopeId: UUID | null, signalId?: string | null): { tools: ToolSet; proposals: SubmittedProposal[] } {
    const proposals: SubmittedProposal[] = [];

    const tools: ToolSet = {
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      read_conversation_history: tool({
        description: 'Read the message history of a conversation.',
        inputSchema: jsonSchema<{ conversationId: string }>({
          type: 'object',
          properties: { conversationId: { type: 'string' } },
          required: ['conversationId'],
        }),
        execute: async ({ conversationId }) => this.context.queryConversationHistory(conversationId as UUID),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      list_agents: tool({
        description: 'List available agent ids and prompt previews. Use this only when the signal does not identify the target agent.',
        inputSchema: jsonSchema<{ query?: string }>({
          type: 'object',
          properties: { query: { type: 'string' } },
        }),
        execute: async ({ query }) => this.filterByQuery(await this.context.queryAgents(), query),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      read_agent_details: tool({
        description: 'Read agent details including system prompt.',
        inputSchema: jsonSchema<{ agentId: string }>({ type: 'object', properties: { agentId: { type: 'string' } }, required: ['agentId'] }),
        execute: async ({ agentId }) => this.context.queryAgentDetails(agentId as UUID),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      list_skills: tool({
        description: 'List available skill ids, descriptions, and file paths. Use this only when the signal does not identify the target skill.',
        inputSchema: jsonSchema<{ query?: string }>({
          type: 'object',
          properties: { query: { type: 'string' } },
        }),
        execute: async ({ query }) => this.filterByQuery(await this.context.querySkills(), query),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      read_skill_files: tool({
        description: 'Read all files of a skill.',
        inputSchema: jsonSchema<{ skillId: string }>({ type: 'object', properties: { skillId: { type: 'string' } }, required: ['skillId'] }),
        execute: async ({ skillId }) => this.context.querySkillFiles(skillId as UUID),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      list_agencies: tool({
        description: 'List available agency ids, step summaries, and quality gate counts. Use this before proposing agency flow changes.',
        inputSchema: jsonSchema<{ query?: string }>({
          type: 'object',
          properties: { query: { type: 'string' } },
        }),
        execute: async ({ query }) => this.filterByQuery(await this.context.queryAgencies(), query),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      read_agency_details: tool({
        description: 'Read agency details including ordered steps, agents, nested agencies, and quality gates.',
        inputSchema: jsonSchema<{ agencyId: string }>({ type: 'object', properties: { agencyId: { type: 'string' } }, required: ['agencyId'] }),
        execute: async ({ agencyId }) => this.context.queryAgencyDetails(agencyId as UUID),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      read_scope_memories: tool({
        description: 'Read active memory entries for background context only. Do not submit memory changes.',
        inputSchema: jsonSchema<{ scopeType: string; scopeId?: string | null }>({
          type: 'object',
          properties: { scopeType: { type: 'string' }, scopeId: { type: 'string', nullable: true } },
          required: ['scopeType'],
        }),
        execute: async ({ scopeType: st, scopeId: si }) => this.context.queryMemories(st, (si as UUID) ?? null),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      list_signals: tool({
        description: 'List recent improvement signals for a scope.',
        inputSchema: jsonSchema<{ scopeType?: string; scopeId?: string | null }>({
          type: 'object',
          properties: { scopeType: { type: 'string' }, scopeId: { type: 'string', nullable: true } },
        }),
        execute: async ({ scopeType: st, scopeId: si }) =>
          this.repository.querySignals({ scopeType: st as MemoryScopeType, scopeId: (si as UUID) ?? null, take: 30 }),
      }),
      // biome-ignore lint/style/useNamingConvention: LLM tool name
      submit_proposal: tool({
        description:
          'Submit one concrete improvement proposal. Use skill to create a new skill when no existing skill covers the work type; use skill_file to update an existing skill file; use agent_prompt for agent prompts; use agency to improve an existing agency workflow and its steps. Include full replacement content, evidence, editPlan, validationPlan, riskNotes, expectedOutcome, and rollbackNotes. Invalid or generic proposals are rejected.',
        inputSchema: jsonSchema<{
          targetType: string;
          targetId?: string | null;
          targetField?: string | null;
          title: string;
          rationale: string;
          proposedChange: Record<string, unknown>;
          metadata?: Record<string, unknown> | null;
        }>({
          type: 'object',
          properties: {
            targetType: {
              type: 'string',
              enum: [ImprovementTargetType.AGENT_PROMPT, ImprovementTargetType.AGENCY, ImprovementTargetType.SKILL, ImprovementTargetType.SKILL_FILE],
            },
            targetId: { type: 'string', nullable: true },
            targetField: { type: 'string', nullable: true },
            title: { type: 'string' },
            rationale: { type: 'string' },
            proposedChange: {
              type: 'object',
              properties: {
                systemPrompt: { type: 'string' },
                name: { type: 'string' },
                description: { type: 'string' },
                content: { type: 'string' },
                files: {
                  type: 'array',
                  minItems: 1,
                  items: {
                    type: 'object',
                    properties: {
                      path: { type: 'string' },
                      content: { type: 'string' },
                    },
                    required: ['path', 'content'],
                  },
                },
                steps: {
                  type: 'array',
                  minItems: 1,
                  items: {
                    type: 'object',
                    properties: {
                      key: { type: 'string' },
                      name: { type: 'string' },
                      description: { type: 'string', nullable: true },
                      order: { type: 'number' },
                      agentId: { type: 'string', nullable: true },
                      subAgencyId: { type: 'string', nullable: true },
                      parentKey: { type: 'string', nullable: true },
                      isQualityGate: { type: 'boolean' },
                      returnToStepKey: { type: 'string', nullable: true },
                      maxRetries: { type: 'number', nullable: true },
                      numberOfReexecutions: { type: 'number', nullable: true },
                    },
                    required: ['key', 'name', 'order', 'isQualityGate'],
                  },
                },
                changeSummary: { type: 'string' },
                target: {
                  type: 'object',
                  properties: {
                    type: { type: 'string' },
                    id: { type: 'string', nullable: true },
                    field: { type: 'string' },
                    path: { type: 'string' },
                    name: { type: 'string' },
                  },
                  required: ['type', 'field'],
                },
                evidence: {
                  type: 'array',
                  minItems: 1,
                  items: {
                    type: 'object',
                    properties: {
                      source: { type: 'string' },
                      excerpt: { type: 'string' },
                      interpretation: { type: 'string' },
                    },
                    required: ['source', 'excerpt', 'interpretation'],
                  },
                },
                editPlan: {
                  type: 'array',
                  minItems: 1,
                  items: {
                    type: 'object',
                    properties: {
                      operation: { type: 'string' },
                      path: { type: 'string' },
                      before: { type: 'string' },
                      after: { type: 'string' },
                    },
                    required: ['operation', 'path', 'before', 'after'],
                  },
                },
                validationPlan: { type: 'array', minItems: 1, items: { type: 'string' } },
                riskNotes: { type: 'array', minItems: 1, items: { type: 'string' } },
                expectedOutcome: { type: 'string' },
                rollbackNotes: { type: 'string' },
              },
              required: ['changeSummary', 'target', 'evidence', 'editPlan', 'validationPlan', 'riskNotes', 'expectedOutcome', 'rollbackNotes'],
            },
            metadata: { type: 'object', nullable: true },
          },
          required: ['targetType', 'title', 'rationale', 'proposedChange'],
        }),
        execute: async (input) => {
          const validationError = this.validateReviewableProposal(input);
          if (validationError) return { success: false, error: validationError };
          const proposal = await this.createProposalUseCase.execute({
            scopeType,
            scopeId,
            targetType: input.targetType as ImprovementTargetType,
            targetId: (input.targetId as UUID) ?? null,
            targetField: input.targetField ?? this.defaultTargetField(input.targetType as ImprovementTargetType),
            title: input.title,
            rationale: input.rationale,
            proposedChange: input.proposedChange,
            signalId: signalId ?? null,
            metadata: {
              ...(input.metadata ?? {}),
              generatedBy: 'signal-evaluation',
              harnessVersion: SIGNAL_EVALUATION_HARNESS_VERSION,
              reviewFields: ['target', 'evidence', 'editPlan', 'validationPlan', 'riskNotes', 'expectedOutcome', 'rollbackNotes'],
            },
          });
          proposals.push({ id: proposal.id, title: proposal.title });
          return { success: true, proposalId: proposal.id };
        },
      }),
    };

    return { tools, proposals };
  }

  private filterByQuery<T>(items: T[], query?: string): T[] {
    const normalized = query?.trim().toLowerCase();
    if (!normalized) return items.slice(0, 40);
    return items.filter((item) => JSON.stringify(item).toLowerCase().includes(normalized)).slice(0, 40);
  }

  private validateReviewableProposal(input: {
    targetType: string;
    targetId?: string | null;
    targetField?: string | null;
    title: string;
    rationale: string;
    proposedChange: Record<string, unknown>;
  }): string | null {
    if (input.title.trim().length < 12) return 'title must name the concrete target and edit.';
    if (input.rationale.trim().length < 80) return 'rationale must explain the evidence and why this is systemic.';
    if (
      ![ImprovementTargetType.AGENT_PROMPT, ImprovementTargetType.AGENCY, ImprovementTargetType.SKILL, ImprovementTargetType.SKILL_FILE].includes(
        input.targetType as ImprovementTargetType,
      )
    ) {
      return 'targetType must be agent_prompt, agency, skill, or skill_file. Memory changes belong to Memory Manager.';
    }

    const change = this.asRecord(input.proposedChange);
    if (!change) return 'proposedChange must be an object.';
    if (!this.hasString(change.changeSummary, 20)) return 'proposedChange.changeSummary must describe the concrete change.';
    if (!this.asRecord(change.target)) return 'proposedChange.target must identify type, id, field, and path or name when available.';
    if (!this.hasNonEmptyArray(change.evidence)) return 'proposedChange.evidence must include at least one evidence item.';
    if (!this.hasNonEmptyArray(change.editPlan)) return 'proposedChange.editPlan must include at least one concrete edit.';
    if (!this.hasNonEmptyArray(change.validationPlan)) return 'proposedChange.validationPlan must include reviewer checks.';
    if (!this.hasNonEmptyArray(change.riskNotes)) return 'proposedChange.riskNotes must include blast radius or risk notes.';
    if (!this.hasString(change.expectedOutcome, 20)) return 'proposedChange.expectedOutcome must describe observable behavior.';
    if (!this.hasString(change.rollbackNotes, 20)) return 'proposedChange.rollbackNotes must explain how to revert.';

    if (input.targetType === ImprovementTargetType.AGENT_PROMPT) {
      if (!input.targetId) return 'targetId is required. Inspect context and choose the exact agent id before submitting.';
      const field = input.targetField ?? this.stringField(this.asRecord(change.target)?.field);
      if (field && field !== 'systemPrompt') return 'agent_prompt proposals must target systemPrompt.';
      if (!this.hasString(change.systemPrompt, 500))
        return 'proposedChange.systemPrompt must be a complete replacement prompt with useful context, not a short fragment.';
    }

    if (input.targetType === ImprovementTargetType.SKILL_FILE) {
      if (!input.targetId) return 'targetId is required. Inspect context and choose the exact skill file id before submitting.';
      const field = input.targetField ?? this.stringField(this.asRecord(change.target)?.field);
      if (field && field !== 'content') return 'skill_file proposals must target content.';
      if (!this.hasString(change.content, 20)) return 'proposedChange.content must contain the complete replacement file content.';
    }

    if (input.targetType === ImprovementTargetType.SKILL) {
      if (input.targetId) return 'skill proposals create new skills and must not set targetId. Use skill_file to update an existing skill file.';
      const field = input.targetField ?? this.stringField(this.asRecord(change.target)?.field);
      if (field && field !== 'files') return 'skill proposals must target files.';
      if (!this.hasString(change.name, 3)) return 'proposedChange.name must contain the new skill name.';
      if (!this.hasString(change.description, 20)) return 'proposedChange.description must explain when to use the skill.';
      const files = this.skillFiles(change.files);
      if (!files.length) return 'proposedChange.files must include at least one complete skill file.';
      const skillMd = files.find((file) => file.path === 'SKILL.md');
      if (!skillMd) return 'proposedChange.files must include SKILL.md.';
      if (!this.hasString(skillMd.content, 300)) return 'proposedChange.files SKILL.md content must contain concrete workflow guidance, not a stub.';
    }

    if (input.targetType === ImprovementTargetType.AGENCY) {
      if (!input.targetId) return 'targetId is required. Inspect context and choose the exact agency id before submitting.';
      const field = input.targetField ?? this.stringField(this.asRecord(change.target)?.field);
      if (field && field !== 'steps') return 'agency proposals must target steps.';
      const steps = this.agencySteps(change.steps);
      if (steps.length === 0) return 'proposedChange.steps must include the complete proposed agency step sequence.';
      if (!steps.some((step) => step.agentId || step.subAgencyId))
        return 'proposedChange.steps must include at least one executable agentId or subAgencyId step.';
      for (const step of steps) {
        if (step.isQualityGate && !step.agentId) return 'quality gate steps must include agentId so the condition can be evaluated.';
        if (step.isQualityGate && !step.returnToStepKey) return 'quality gate steps must include returnToStepKey so the flow can loop back explicitly.';
      }
    }

    return null;
  }

  private defaultTargetField(targetType: ImprovementTargetType): string {
    if (targetType === ImprovementTargetType.AGENT_PROMPT) return 'systemPrompt';
    if (targetType === ImprovementTargetType.AGENCY) return 'steps';
    if (targetType === ImprovementTargetType.SKILL) return 'files';
    return 'content';
  }

  private asRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  }

  private hasString(value: unknown, minLength: number): boolean {
    return typeof value === 'string' && value.trim().length >= minLength;
  }

  private hasNonEmptyArray(value: unknown): boolean {
    return Array.isArray(value) && value.length > 0;
  }

  private stringField(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value : null;
  }

  private skillFiles(value: unknown): Array<{ path: string; content: unknown }> {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
      const record = this.asRecord(item);
      if (!record) return [];
      const path = this.stringField(record.path);
      if (!path) return [];
      return [{ path, content: record.content }];
    });
  }

  private agencySteps(
    value: unknown,
  ): Array<{ key: string; name: string; agentId?: string | null; subAgencyId?: string | null; isQualityGate: boolean; returnToStepKey?: string | null }> {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => {
      const record = this.asRecord(item);
      if (!record) return [];
      const key = this.stringField(record.key);
      const name = this.stringField(record.name);
      if (!key || !name) return [];
      return [
        {
          key,
          name,
          agentId: this.stringField(record.agentId),
          subAgencyId: this.stringField(record.subAgencyId),
          isQualityGate: record.isQualityGate === true,
          returnToStepKey: this.stringField(record.returnToStepKey),
        },
      ];
    });
  }
}
