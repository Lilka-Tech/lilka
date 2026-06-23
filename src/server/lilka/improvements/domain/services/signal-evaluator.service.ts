import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { MemoryScopeType } from '@/server/shared/enums/memories/memory-scope-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { EvaluatorContextContract } from '../contracts/evaluator-context.contract';
import { SignalEvaluationAiContract, SignalEvaluationConfigContract } from '../contracts/signal-evaluation-ai.contract';
import { SignalEvaluationToolSetContract, type SubmittedProposal } from '../contracts/signal-evaluation-tool-set.contract';
import type { ImprovementSignalEntity } from '../entities/improvement-signal.entity';
import { ImprovementRepository } from '../repositories/improvement.repository';

@Injectable()
export class SignalEvaluatorService {
  constructor(
    @InjectPinoLogger(SignalEvaluatorService.name)
    private readonly logger: PinoLogger,
    private readonly evaluationConfig: SignalEvaluationConfigContract,
    private readonly evaluationAi: SignalEvaluationAiContract,
    private readonly repository: ImprovementRepository,
    private readonly evaluatorToolSet: SignalEvaluationToolSetContract,
    private readonly evaluatorContext: EvaluatorContextContract,
    private readonly userSettingsService: GetOrCreateDefaultUserSettingsUseCase,
  ) {}

  async evaluateConversation(conversationId: UUID): Promise<SubmittedProposal[]> {
    const signals = await this.repository.findUnprocessedSignals({ conversationId });
    if (signals.length === 0) return [];
    this.logger.info(`Evaluating ${signals.length} signals for conversation ${conversationId}`);
    return this.evaluate(signals);
  }

  async evaluateTask(taskId: UUID): Promise<SubmittedProposal[]> {
    const signals = await this.repository.findUnprocessedSignals({ taskId });
    if (signals.length === 0) return [];
    this.logger.info(`Evaluating ${signals.length} signals for task ${taskId}`);
    return this.evaluate(signals);
  }

  async evaluateSignal(signal: ImprovementSignalEntity): Promise<SubmittedProposal[]> {
    this.logger.info(`Evaluating single signal ${signal.id}`);
    return this.evaluate([signal]);
  }

  private async evaluate(signals: ImprovementSignalEntity[]): Promise<SubmittedProposal[]> {
    const config = await this.evaluationConfig.query();
    if (!config) {
      this.logger.warn('Signal evaluation has no model configured, skipping evaluation');
      return [];
    }

    const firstSignal = signals[0];
    const policy = await this.repository.resolvePolicy({
      scopeType: firstSignal.scopeType,
      scopeId: firstSignal.scopeId ?? null,
    });
    if (policy.evaluationEnabled === false) {
      this.logger.info(`Signal evaluation disabled by policy for ${firstSignal.scopeType}, skipping evaluation`);
      return [];
    }

    const { tools, proposals } = this.evaluatorToolSet.build(firstSignal.scopeType, firstSignal.scopeId ?? null, firstSignal.id);
    const signalIds = signals.map((s) => s.id);

    const userPrompt = await this.formatSignalsPrompt(signals);
    const userSettings = await this.userSettingsService.execute();

    try {
      await this.evaluationAi.run({
        config,
        userPrompt,
        tools,
        maxSteps: 15,
        timeoutMs: userSettings.defaultTimeout ?? undefined,
      });

      await this.repository.markSignalsAsProcessed(signalIds);
      this.logger.info(`Evaluation complete: ${proposals.length} proposals created`);
      return proposals;
    } catch (error) {
      this.logger.error(`Evaluation failed: ${error instanceof Error ? error.message : String(error)}`);
      if (proposals.length > 0) {
        await this.repository.markSignalsAsProcessed(signalIds);
        this.logger.warn(`Evaluation failed after ${proposals.length} proposals were created; marked signals as processed to avoid duplicate proposals`);
        return proposals;
      }
      return [];
    }
  }

  private async formatSignalsPrompt(signals: ImprovementSignalEntity[]): Promise<string> {
    const formatted = signals
      .map((s, i) =>
        [
          `## Signal ${i + 1}`,
          `- Type: ${s.type}`,
          `- Scope: ${s.scopeType}${s.scopeId ? ` (${s.scopeId})` : ''}`,
          `- Source: ${s.source ?? 'unknown'}`,
          s.conversationId ? `- Conversation: ${s.conversationId}` : null,
          s.taskId ? `- Task: ${s.taskId}` : null,
          `- Content: ${s.content}`,
          s.metadata ? `- Metadata: ${JSON.stringify(s.metadata)}` : null,
        ]
          .filter(Boolean)
          .join('\n'),
      )
      .join('\n\n');

    const contextPacket = await this.formatContextPacket(signals);

    return [
      'Analyze the following Lilka improvement signals and follow this exact flow:',
      '1. ANALYZE CONVERSATION: Examine the conversation history and signals to understand the work performed, the user requirements, and the solutions provided.',
      '2. SEARCH FOR SKILLS: Search for existing skills that relate to the work done in the conversation. Use tools to inspect their content.',
      '3. REVIEW AGENCY FLOWS: If the signal involves an agency execution or workflow design, inspect the existing agency steps and compare them against the Lilka Agent & Agency Architect skill: every agency needs ordered executable steps, clear agent/sub-agency ownership, and quality gates when review or retry loops are required.',
      '4. IMPROVE OR CREATE SKILLS: For any identified workflow, you MUST ensure a skill exists. Either improve an existing skill or create a new one. EVERY workflow worked on in a conversation should have a corresponding skill to handle it in the future.',
      '',
      'Create proposals ONLY when the evidence supports a concrete edit.',
      'If you create a proposal, it must name the exact target id, target field or file, full replacement content, evidence, edit plan, validation plan, risk notes, expected outcome, and rollback notes.',
      'If the context packet is not enough to identify what would be edited and where, use tools to inspect more context. If it is still ambiguous, create no proposal.',
      formatted,
      contextPacket,
    ].join('\n\n');
  }

  private async formatContextPacket(signals: ImprovementSignalEntity[]): Promise<string> {
    const sections: string[] = [];
    const conversationIds = this.unique(signals.map((signal) => signal.conversationId).filter((id): id is UUID => Boolean(id))).slice(0, 3);
    const agentIds = this.unique(
      signals
        .map((signal) => (signal.scopeType === MemoryScopeType.AGENT ? signal.scopeId : null) ?? this.metadataUuid(signal, ['agentId', 'targetAgentId']))
        .filter((id): id is UUID => Boolean(id)),
    ).slice(0, 5);
    const skillIds = this.unique(
      signals
        .map((signal) => (signal.scopeType === MemoryScopeType.SKILL ? signal.scopeId : null) ?? this.metadataUuid(signal, ['skillId', 'targetSkillId']))
        .filter((id): id is UUID => Boolean(id)),
    ).slice(0, 5);
    const agencyIds = this.unique(
      signals
        .map((signal) => (signal.scopeType === MemoryScopeType.AGENCY ? signal.scopeId : null) ?? this.metadataUuid(signal, ['agencyId', 'targetAgencyId']))
        .filter((id): id is UUID => Boolean(id)),
    ).slice(0, 5);
    const scopeKeys = this.unique(signals.map((signal) => `${signal.scopeType}:${signal.scopeId ?? ''}`)).slice(0, 5);

    for (const conversationId of conversationIds) {
      const history = await this.safeLoad(`conversation ${conversationId}`, () => this.evaluatorContext.queryConversationHistory(conversationId));
      if (!history) continue;
      sections.push(
        [
          `### Conversation ${conversationId}`,
          history
            .slice(-20)
            .map((message, index) =>
              [`Message ${index + 1} (${message.role}, ${message.createdAt.toISOString()})`, this.truncate(message.content, 1_200)].join('\n'),
            )
            .join('\n\n') || 'No messages found.',
        ].join('\n'),
      );
    }

    for (const agentId of agentIds) {
      const agent = await this.safeLoad(`agent ${agentId}`, () => this.evaluatorContext.queryAgentDetails(agentId));
      if (!agent) continue;
      sections.push(
        [
          `### Agent target ${agent.id}`,
          `Name: ${agent.name}`,
          `Type: ${agent.type ?? 'unknown'}`,
          agent.description ? `Description: ${agent.description}` : null,
          `Temperature: ${agent.temperature ?? 'default'}`,
          `Reasoning effort: ${agent.reasoningEffort ?? 'default'}`,
          'Current systemPrompt:',
          this.truncate(agent.systemPrompt || '(empty)', 8_000),
        ]
          .filter(Boolean)
          .join('\n'),
      );
    }

    for (const skillId of skillIds) {
      const files = await this.safeLoad(`skill ${skillId}`, () => this.evaluatorContext.querySkillFiles(skillId));
      if (!files) continue;
      sections.push(
        [
          `### Skill target ${skillId}`,
          files
            .slice(0, 8)
            .map((file) => [`File id: ${file.id}`, `Path: ${file.path}`, this.truncate(file.content, 6_000)].join('\n'))
            .join('\n\n') || 'No skill files found.',
        ].join('\n'),
      );
    }

    for (const agencyId of agencyIds) {
      const agency = await this.safeLoad(`agency ${agencyId}`, () => this.evaluatorContext.queryAgencyDetails(agencyId));
      if (!agency) continue;
      sections.push(
        [
          `### Agency target ${agency.id}`,
          `Name: ${agency.name}`,
          `Description: ${agency.description}`,
          agency.outputPath ? `Output path: ${agency.outputPath}` : null,
          agency.outputFormat ? `Output format: ${agency.outputFormat}` : null,
          'Steps:',
          agency.steps
            .slice(0, 40)
            .map((step) =>
              [
                `Step id: ${step.id}`,
                `Order: ${step.order}`,
                `Name: ${step.name}`,
                step.description ? `Description: ${this.truncate(step.description, 500)}` : null,
                step.agentId ? `Agent: ${step.agentName ?? 'unknown'} (${step.agentId})` : null,
                step.subAgencyId ? `Sub-agency: ${step.subAgencyName ?? 'unknown'} (${step.subAgencyId})` : null,
                step.parentId ? `Parent step id: ${step.parentId}` : null,
                step.allowedNextStepIds?.length ? `Allowed next steps: ${step.allowedNextStepIds.join(', ')}` : 'Allowed next steps: default/sequential',
                step.maxRetries != null ? `Max retries: ${step.maxRetries}` : null,
              ]
                .filter(Boolean)
                .join('\n'),
            )
            .join('\n\n') || 'No steps found.',
        ]
          .filter(Boolean)
          .join('\n'),
      );
    }

    for (const key of scopeKeys) {
      const [scopeType, scopeId = ''] = key.split(':') as [MemoryScopeType, string];
      const normalizedScopeId = scopeId ? (scopeId as UUID) : null;
      const memories = await this.safeLoad(`memories ${key}`, () => this.evaluatorContext.queryMemories(scopeType, normalizedScopeId));
      if (memories?.length) {
        sections.push(
          [
            `### Memory background ${scopeType}${normalizedScopeId ? ` ${normalizedScopeId}` : ''}`,
            memories
              .slice(0, 8)
              .map((memory) => [`Memory id: ${memory.id}`, `Title: ${memory.title}`, this.truncate(memory.content, 1_000)].join('\n'))
              .join('\n\n'),
          ].join('\n'),
        );
      }

      const relatedSignals = await this.safeLoad(`related signals ${key}`, () =>
        this.repository.querySignals({ scopeType, scopeId: normalizedScopeId, take: 12 }),
      );
      if (relatedSignals?.length) {
        sections.push(
          [
            `### Recent related signals ${scopeType}${normalizedScopeId ? ` ${normalizedScopeId}` : ''}`,
            relatedSignals
              .map((signal) =>
                [`Signal id: ${signal.id}`, `Type: ${signal.type}`, `Source: ${signal.source ?? 'unknown'}`, this.truncate(signal.content, 700)].join('\n'),
              )
              .join('\n\n'),
          ].join('\n'),
        );
      }
    }

    if (agentIds.length === 0) {
      const agents = await this.safeLoad('agent candidates', () => this.evaluatorContext.queryAgents());
      if (agents?.length) {
        sections.push(
          [
            '### Agent candidates',
            agents
              .slice(0, 30)
              .map((agent) =>
                [
                  `Agent id: ${agent.id}`,
                  `Name: ${agent.name}`,
                  `Type: ${agent.type ?? 'unknown'}`,
                  agent.description ? `Description: ${agent.description}` : null,
                  agent.skillIds.length ? `Skill ids: ${agent.skillIds.join(', ')}` : null,
                  agent.systemPromptPreview ? `Prompt preview: ${agent.systemPromptPreview}` : null,
                ]
                  .filter(Boolean)
                  .join('\n'),
              )
              .join('\n\n'),
          ].join('\n'),
        );
      }
    }

    if (skillIds.length === 0) {
      const skills = await this.safeLoad('skill candidates', () => this.evaluatorContext.querySkills());
      if (skills?.length) {
        sections.push(
          [
            '### Skill candidates',
            skills
              .slice(0, 30)
              .map((skill) =>
                [
                  `Skill id: ${skill.id}`,
                  `Name: ${skill.name}`,
                  skill.description ? `Description: ${skill.description}` : null,
                  `Files: ${skill.filePaths.join(', ') || `${skill.fileCount} files`}`,
                ]
                  .filter(Boolean)
                  .join('\n'),
              )
              .join('\n\n'),
          ].join('\n'),
        );
      }
    }

    if (agencyIds.length === 0) {
      const agencies = await this.safeLoad('agency candidates', () => this.evaluatorContext.queryAgencies());
      if (agencies?.length) {
        sections.push(
          [
            '### Agency candidates',
            agencies
              .slice(0, 30)
              .map((agency) =>
                [
                  `Agency id: ${agency.id}`,
                  `Name: ${agency.name}`,
                  agency.description ? `Description: ${agency.description}` : null,
                  `Steps: ${agency.stepCount}`,
                  agency.stepNames.length ? `Step names: ${agency.stepNames.join(', ')}` : null,
                ]
                  .filter(Boolean)
                  .join('\n'),
              )
              .join('\n\n'),
          ].join('\n'),
        );
      }
    }

    return ['## Context packet', sections.join('\n\n') || 'No additional context was available. Use tools if a concrete target can be identified.'].join(
      '\n\n',
    );
  }

  private unique<T>(values: T[]): T[] {
    return Array.from(new Set(values));
  }

  private metadataUuid(signal: ImprovementSignalEntity, keys: string[]): UUID | null {
    const metadata = signal.metadata;
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
    for (const key of keys) {
      const value = metadata[key];
      if (typeof value === 'string' && value.trim()) return value as UUID;
    }
    return null;
  }

  private truncate(value: string, maxLength: number): string {
    if (value.length <= maxLength) return value;
    return `${value.slice(0, maxLength)}\n[truncated ${value.length - maxLength} chars]`;
  }

  private async safeLoad<T>(label: string, load: () => Promise<T>): Promise<T | null> {
    try {
      return await load();
    } catch (error) {
      this.logger.warn(`Could not load evaluator context ${label}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }
}
