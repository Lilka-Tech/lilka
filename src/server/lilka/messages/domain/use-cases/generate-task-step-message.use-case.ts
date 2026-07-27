import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { AGENCY_FINAL_STEP_NAME, AGENCY_OUTCOME_LABELS, isAgencyOutcomeLabel } from '@/server/shared/constants/agency-final-step.constants';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import type {
  AssistantGenerationResult,
  LocalAttachmentRef,
  MessageStreamChunk,
  ParsedUserPrompt,
  StoredStreamPart,
  WorkspaceContext,
} from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import type { AcpPermittedMcp } from '../../outbound/adapters/acp-stream.adapter';
import { AcpStreamAdapter } from '../../outbound/adapters/acp-stream.adapter';
import { AgentContract } from '../contracts/agent.contract';
import { AiContract } from '../contracts/ai.contract';
import { MemoryContextContract } from '../contracts/memory-context.contract';
import { StepContextContract } from '../contracts/step-context.contract';
import { UserSettingsContract } from '../contracts/user-settings.contract';
import { MessagesRepository } from '../repositories/messages.repository';
import { AgentCapabilityResolverService } from '../services/agent-capability-resolver.service';
import { AssistantStreamCollectorService } from '../services/assistant-stream-collector.service';
import { LocalAttachmentResolverService } from '../services/local-attachment-resolver.service';
import { MessageStreamService } from '../services/message-stream.service';
import { PromptDirectiveResolverService } from '../services/prompt-directive-resolver.service';
import { UserPromptParserService } from '../services/user-prompt-parser.service';

type AgencyWorkflowPromptContext = {
  name: string;
  description: string;
  members: Array<{
    stepId: string;
    stepName: string;
    stepDescription: string | null;
    agentName: string;
    allowedNextStepIds: string[];
  }>;
};

type StepContextWithWorkflow = Awaited<ReturnType<StepContextContract['queryTaskStepContext']>> & {
  agencyWorkflow?: AgencyWorkflowPromptContext | null;
  allowedNextStepIds?: string[];
  finalStepId?: string | null;
};

type SendTaskStreamPart = StoredStreamPart & {
  type: 'tool-call';
  toolName: 'send_task';
  input: {
    instruction?: unknown;
    targetStepId?: unknown;
    label?: unknown;
  };
};

type CompleteSubagencyStreamPart = StoredStreamPart & {
  type: 'tool-call';
  toolName: 'complete_subagency';
  input: {
    output?: unknown;
    targetStepId?: unknown;
  };
};

@Injectable()
export class GenerateTaskStepMessageUseCase {
  constructor(
    private readonly userPromptParser: UserPromptParserService,
    private readonly aiContract: AiContract,
    private readonly acpStream: AcpStreamAdapter,
    private readonly userSettingsService: UserSettingsContract,
    private readonly messagesRepository: MessagesRepository,
    private readonly agentService: AgentContract,
    private readonly stepContextService: StepContextContract,
    private readonly promptDirectiveResolver: PromptDirectiveResolverService,
    private readonly localAttachmentResolver: LocalAttachmentResolverService,
    private readonly streamCollector: AssistantStreamCollectorService,
    private readonly messageStream: MessageStreamService,
    private readonly memoryContext: MemoryContextContract,
    private readonly updateStepUseCase: UpdateStepUseCase,
    private readonly capabilityResolver: AgentCapabilityResolverService,
    @InjectPinoLogger(GenerateTaskStepMessageUseCase.name)
    private readonly logger: PinoLogger,
  ) {}

  async execute(input: {
    taskId: string;
    stepId?: string | null;
    agentId?: string | null;
    agencyId?: string | null;
    stepName?: string;
    stepDescription?: string | null;
    input: string;
    originalTaskInput?: string;
    inputSource?: 'user-input' | 'previous-step-output';
    content?: StreamContentPart[];
    attachments?: LocalAttachmentRef[];
    context?: WorkspaceContext;
    abortSignal?: AbortSignal;
    canExitSubagency?: boolean;
    forceSendTaskHandoff?: boolean;
    onChunk?: (chunk: MessageStreamChunk) => void;
    resolveStepExecutions?: () => Promise<
      Array<{
        stepId: string;
        stepName: string;
        agentName?: string | null;
        status: string;
        attempt?: number;
        input: string;
        output?: string | null;
        startedAt?: string;
        completedAt?: string;
        validation?: { status: string; feedback?: string } | null;
      }>
    >;
  }): Promise<{
    messageId: string;
    output: string;
    usage?: AssistantGenerationResult['usage'];
    sendTasks?: Array<{
      instruction: string;
      targetStepId?: string | null;
      label?: import('@/server/shared/constants/agency-final-step.constants').AgencyOutcomeLabel | null;
    }>;
    subagencyExit?: { output: string; targetStepId?: string | null } | null;
  }> {
    this.logger.info(
      `Generating task message stream: ${JSON.stringify({
        taskId: input.taskId,
        stepId: input.stepId,
        agentId: input.agentId,
        promptLength: input.input.length,
        contentParts: input.content?.length ?? 0,
        attachments: input.attachments?.length ?? 0,
        hasContext: Boolean(input.context),
      })}`,
    );

    let resultStream: ReturnType<AiContract['generateStream']> | undefined;
    let partialText = '';
    let assistantPersisted = false;

    const step = await this.resolveStepContext(input);
    const streamStepId = step.id;
    const persistedStepId = input.stepId ? (input.stepId as UUID) : null;
    const agent = await this.agentService.queryAgentById(step.agentId);
    this.logger.info(
      `Loaded agent for task step message: ${JSON.stringify({ taskId: input.taskId, stepId: step.id, agentId: step.agentId, model: agent.model?.name })}`,
    );

    const resolvedPrompt = await this.promptDirectiveResolver.resolve(input.input);

    const taskPrompt = this.formatTaskPrompt({
      userPrompt: resolvedPrompt.prompt,
      originalTaskInput: input.originalTaskInput,
      stepName: step.name,
      stepDescription: step.description,
      inputSource: input.inputSource,
      agencyWorkflow: step.agencyWorkflow,
      allowedNextStepIds: step.allowedNextStepIds,
      finalStepId: step.finalStepId,
    });

    const model = agent.model;
    const attachmentParts = model ? await this.localAttachmentResolver.resolve(input.attachments ?? [], model) : [];

    const userSettings = await this.userSettingsService.getOrCreateDefault();

    const parsedPrompt = [
      ...(input.content ? this.parseContentParts(input.content, taskPrompt) : this.userPromptParser.parse(taskPrompt)),
      ...resolvedPrompt.parts,
      ...attachmentParts,
    ];

    await this.messagesRepository.createUserTaskMessage(input.taskId as UUID, persistedStepId, parsedPrompt);

    this.logger.info(
      `Prepared task prompt: ${JSON.stringify({
        taskId: input.taskId,
        stepId: input.stepId,
        parts: parsedPrompt.length,
        directiveParts: resolvedPrompt.parts.length,
        attachmentParts: attachmentParts.length,
      })}`,
    );

    const systemPrompt = agent.systemPrompt ?? undefined;

    // Memory context is built for every agent, ACP included — ACP is an execution backend, not a
    // memory boundary.
    const memoryContext = await this.memoryContext.buildContext({
      agentId: step.agentId as UUID,
      agencyId: (step.agencyId ?? null) as UUID | null,
      conversationId: null,
      query: input.input,
    });

    try {
      const isAcpAgent = agent.type === AgentType.ACP || agent.type === AgentType.SYSTEM || Boolean(agent.acpCommand) || Boolean(agent.acpProvider);

      if (isAcpAgent) {
        const { skills } = await this.capabilityResolver.resolve(step.agentId as UUID);
        const acpProviders = this.resolveAcpProviderSequence(agent);
        if (acpProviders.length === 0) {
          throw new Error(`Agent ${agent.id} has no ACP provider configured`);
        }

        let lastAcpError: unknown;
        for (const [acpIndex, acpProvider] of acpProviders.entries()) {
          try {
            resultStream = this.acpStream.generateStream({
              agent,
              history: [],
              userPrompt: taskPrompt,
              workspaceCwd: input.context?.currentPath,
              abortSignal: input.abortSignal,
              skills,
              permittedMcps: this.resolvePermittedMcps(agent),
              memoryContext,
              orchestration: { canExitSubagency: input.canExitSubagency ?? false },
              acpCommand: acpProvider.command,
              acpArgs: acpProvider.args?.length ? JSON.stringify(acpProvider.args) : null,
              acpEnv: acpProvider.envData ? JSON.stringify(acpProvider.envData) : null,
            });
            break;
          } catch (error) {
            lastAcpError = error;
            if (acpIndex < acpProviders.length - 1 && this.isAcpRetryableError(error)) {
              this.logger.warn(
                `[task-step:acp-fallback] agent="${agent.name}" failedProvider="${acpProvider.name}" nextProvider="${acpProviders[acpIndex + 1]?.name ?? 'none'}" reason="${this.errorMessage(error)}"`,
              );
              continue;
            }
            throw error;
          }
        }

        if (!resultStream) {
          throw lastAcpError instanceof Error ? lastAcpError : new Error('All ACP providers failed');
        }
      } else {
        if (!model) throw new Error(`Agent ${agent.id} has no model configured`);
        resultStream = this.aiContract.generateStream({
          agent: { ...agent, systemPrompt },
          userSettings,
          parsedPrompt,
          history: [],
          model,
          context: input.context,
          memoryContext,
          taskId: input.taskId,
          taskContext: {
            taskId: input.taskId,
            stepId: step.id ?? null,
            agencyId: step.agencyId ?? null,
            canExitSubagency: input.canExitSubagency ?? false,
            finalStepId: step.finalStepId ?? null,
            resolveStepExecutions: input.resolveStepExecutions,
          },
          abortSignal: input.abortSignal,
          streamControls: input.forceSendTaskHandoff
            ? {
                toolChoice: { type: 'tool', toolName: 'send_task' },
                activeTools: ['send_task'],
              }
            : undefined,
          onContextReady: async (contextSnapshot) => {
            if (persistedStepId) {
              try {
                await this.updateStepUseCase.execute({
                  id: persistedStepId,
                  executionContext: contextSnapshot,
                });
              } catch (updateErr) {
                this.logger.error(`Failed to update execution context for step ${persistedStepId}: ${updateErr}`);
              }
            }
          },
        });
      }

      const generation = await this.streamCollector.collect(
        resultStream,
        (chunk) => {
          this.messageStream.publishTaskChunk(input.taskId, streamStepId, chunk);
          input.onChunk?.(chunk);
        },
        (text) => {
          partialText += text;
        },
      );

      const streamError = generation.streamParts.find((part) => part.type === 'error') as { error?: unknown } | undefined;
      if (!generation.text.trim() && streamError) {
        const rawError = streamError.error;
        const message =
          typeof rawError === 'string'
            ? rawError
            : rawError instanceof Error
              ? rawError.message
              : rawError && typeof rawError === 'object' && typeof (rawError as { message?: unknown }).message === 'string'
                ? (rawError as { message: string }).message
                : 'Model generation failed';
        throw new Error(`Task step "${step.name}" failed: ${message}`);
      }

      if (generation.usage && agent.model) {
        generation.usage.costUsd = LanguageModelUsageHelper.calculateCost({
          inputTokens: generation.usage.inputTokens,
          outputTokens: generation.usage.outputTokens,
          pricePerMTokensIn: agent.model.pricePerMTokensIn,
          pricePerMTokensOut: agent.model.pricePerMTokensOut,
        });
        generation.usage.contextWindow = agent.model.contextWindow ?? undefined;
      }

      const assistantMessage = await this.messagesRepository.createAssistantTaskMessage(input.taskId as UUID, persistedStepId, generation);
      assistantPersisted = true;

      this.logger.info(
        `Generated task message stream: ${JSON.stringify({ taskId: input.taskId, textLength: generation.text.length, streamParts: generation.streamParts.length })}`,
      );

      const sendTasks = generation.streamParts
        .filter((part): part is SendTaskStreamPart => this.isSendTaskStreamPart(part))
        .map((part) => ({
          instruction: typeof part.input.instruction === 'string' ? part.input.instruction : '',
          targetStepId: typeof part.input.targetStepId === 'string' ? part.input.targetStepId : null,
          label: isAgencyOutcomeLabel(part.input.label) ? part.input.label : null,
        }));

      const exitPart = generation.streamParts.find((part): part is CompleteSubagencyStreamPart => this.isCompleteSubagencyStreamPart(part));
      const subagencyExit = exitPart
        ? {
            output: typeof exitPart.input.output === 'string' ? exitPart.input.output : generation.text,
            targetStepId: typeof exitPart.input.targetStepId === 'string' ? exitPart.input.targetStepId : null,
          }
        : null;

      return { messageId: assistantMessage.id, output: generation.text, usage: generation.usage, sendTasks, subagencyExit };
    } catch (error) {
      if (!assistantPersisted && partialText.trim().length > 0) {
        await this.messagesRepository.createAssistantTaskMessage(input.taskId as UUID, persistedStepId, { text: partialText, streamParts: [] });
      }
      this.logger.error(`Failed to generate task message stream: ${JSON.stringify({ taskId: input.taskId, error: this.errorMessage(error) })}`);
      throw error;
    } finally {
      if (resultStream?.return) {
        await resultStream.return(undefined as never);
      }
    }
  }

  private formatTaskPrompt(input: {
    userPrompt: string;
    originalTaskInput?: string;
    stepName?: string;
    stepDescription?: string | null;
    inputSource?: 'user-input' | 'previous-step-output';
    agencyWorkflow?: AgencyWorkflowPromptContext | null;
    allowedNextStepIds?: string[];
    finalStepId?: string | null;
  }): string {
    const sections = [
      ['Task step', input.stepName ?? 'Unspecified step'],
      ['Step description', input.stepDescription?.trim() || 'No step description provided.'],
    ];

    // Original task input is always visible — like the card description in a project board
    if (input.originalTaskInput && input.inputSource !== 'user-input') {
      sections.push(['Original Task (your mission — do not modify)', input.originalTaskInput]);
    }

    if (input.agencyWorkflow) {
      const teamOverview = [
        `Team Name: ${input.agencyWorkflow.name}`,
        `Team Goal: ${input.agencyWorkflow.description}`,
        '',
        'Team Members:',
        ...input.agencyWorkflow.members.map(
          (m) => `- ${m.agentName} (Role: ${m.stepName}${m.stepDescription ? ` - ${m.stepDescription}` : ''}) [stepId: ${m.stepId}]`,
        ),
        '',
        '╔══════════════════════════════════════════════════════════════════╗',
        '║  CRITICAL: YOU MUST CALL send_task BEFORE YOUR TURN ENDS.      ║',
        '║  IF YOU DO NOT CALL send_task, THE TASK WILL AUTOMATICALLY     ║',
        '║  BE ROUTED TO THE FAIL STEP. THIS IS NOT OPTIONAL.             ║',
        '╚══════════════════════════════════════════════════════════════════╝',
        '',
        'MANDATORY WORKFLOW RULES:',
        '',
        '1. You are part of a multi-agent team. Each agent completes their work and MUST route the task forward.',
        '',
        '2. ⚠️  AFTER COMPLETING YOUR WORK, YOU MUST CALL "send_task" WITH:',
        '   - "instruction": your output/result/handoff message',
        '   - "targetStepId": the stepId of the next team member',
        '',
        '3. Your allowed destinations:',
        ...(input.allowedNextStepIds?.length
          ? input.allowedNextStepIds.map((id) => {
              const member = input.agencyWorkflow?.members.find((m) => m.stepId === id);
              return `   → ${id} (${member?.stepName ?? 'Unknown step'})`;
            })
          : ['   → (Check Team Members above for valid stepIds)']),
        '',
        `4. To FINISH the agency: route to "${AGENCY_FINAL_STEP_NAME}" [stepId: ${input.finalStepId ?? 'unknown'}] with label: ${AGENCY_OUTCOME_LABELS.join(', ')}.`,
        '',
        '5. Use "list_executions" and "read_execution" tools to inspect what previous agents have done.',
        '',
        '⛔ FAILURE CONDITION: If your response ends without a send_task call, the task FAILS IMMEDIATELY.',
        '   There is NO automatic advancement. You MUST explicitly route with send_task.',
      ].join('\n');
      sections.push(['Team Overview', teamOverview]);
    }

    sections.push(['Input source', input.inputSource ?? 'previous-step-output'], ['Input', input.userPrompt]);

    return sections.map(([title, content]) => `${title}:\n${content}`).join('\n\n');
  }

  private async resolveStepContext(input: {
    stepId?: string | null;
    agentId?: string | null;
    agencyId?: string | null;
    stepName?: string;
    stepDescription?: string | null;
  }): Promise<StepContextWithWorkflow> {
    if (input.stepId) return this.stepContextService.queryTaskStepContext(input.stepId);
    if (!input.agentId) throw new Error('Task agent execution requires agentId when stepId is not provided');
    return {
      id: `agent:${input.agentId}`,
      name: input.stepName ?? 'Agent task',
      description: input.stepDescription ?? null,
      agentId: input.agentId,
      agentName: null,
      agencyId: input.agencyId ?? null,
      allowedNextStepIds: [],
    };
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  private resolveAcpProviderSequence(agent: AgentEntity): Array<{ name: string; command: string; args?: string[]; envData?: Record<string, string> }> {
    const providers: Array<{ name: string; command: string; args?: string[]; envData?: Record<string, string> }> = [];

    if (agent.acpProvider) {
      providers.push(agent.acpProvider);
    } else if (agent.acpCommand) {
      providers.push({
        name: agent.name,
        command: agent.acpCommand,
        args: agent.acpArgs ? JSON.parse(agent.acpArgs) : undefined,
        envData: agent.acpEnv ? JSON.parse(agent.acpEnv) : undefined,
      });
    }

    if (agent.fallbackAcpProviders) {
      providers.push(...agent.fallbackAcpProviders);
    }

    return providers;
  }

  private isAcpRetryableError(error: unknown): boolean {
    if (error instanceof Error) {
      const msg = error.message.toLowerCase();
      return (
        msg.includes('spawn') ||
        msg.includes('enoent') ||
        msg.includes('timeout') ||
        msg.includes('exited') ||
        msg.includes('killed') ||
        msg.includes('process')
      );
    }
    return false;
  }

  private resolvePermittedMcps(agent: AgentEntity): AcpPermittedMcp[] {
    return (agent.toolCallPermissions ?? []).flatMap((permission) => {
      if (permission.kind !== ToolCallPermissionKind.MCP || !permission.mcp) return [];
      const mcp = permission.mcp;
      return [{ name: mcp.name, transport: mcp.transport, command: mcp.command, args: mcp.args, url: mcp.url, envData: mcp.envData }];
    });
  }

  private isSendTaskStreamPart(part: StoredStreamPart): part is SendTaskStreamPart {
    if (part.type !== 'tool-call' || part.toolName !== 'send_task') return false;
    return Boolean(part.input && typeof part.input === 'object');
  }

  private isCompleteSubagencyStreamPart(part: StoredStreamPart): part is CompleteSubagencyStreamPart {
    if (part.type !== 'tool-call' || part.toolName !== 'complete_subagency') return false;
    return Boolean(part.input && typeof part.input === 'object');
  }

  private parseContentParts(content: StreamContentPart[], textOverride: string): ParsedUserPrompt[] {
    let replacedText = false;
    const parts = content.map((part) => {
      if (part.type === 'text') {
        if (!replacedText) {
          replacedText = true;
          return { type: 'text' as const, text: textOverride };
        }
        return { type: 'text' as const, text: part.text };
      }
      return {
        type: 'file' as const,
        mediaType: part.mimeType,
        url: part.type === 'image' ? (part.dataUrl ?? '') : `attachment://${part.attachmentId}`,
        delivery: 'text' as const,
        dataUrl: part.type === 'image' ? part.dataUrl : undefined,
        textPreview: part.type === 'file' ? part.textPreview : undefined,
        name: part.name,
        path: part.path,
        size: part.size,
      };
    });
    return replacedText ? parts : [{ type: 'text' as const, text: textOverride }, ...parts];
  }
}

type StreamContentPart =
  | { type: 'text'; text: string }
  | {
      type: 'image' | 'file';
      attachmentId: string;
      name: string;
      mimeType: string;
      size: number;
      dataUrl?: string;
      textPreview?: string;
      path?: string;
      delivery?: 'native' | 'text';
    };
