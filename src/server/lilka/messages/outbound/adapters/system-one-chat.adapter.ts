import { Injectable, Optional } from '@nestjs/common';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { resolveProjectToolAfterPlan } from '@/server/lilka/hooks/application/runtime/tool-after-plan';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain';
import type { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { ToolLifecycleEvent } from '@/server/lilka/tools/application/services/tool-hook-lifecycle.service';
import { advisorToolNamesFor } from '@/server/lilka/tools/domain/services/advisor-tool-name';
import type { UserSettingsEntity } from '@/server/lilka/user-settings/domain/entities/user-settings.entity';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';
import type { UUID } from '@/server/shared/types/uuid';
import { AdvisorExecutorContract } from '../../domain/contracts/advisor-executor.contract';
import { SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { AgentCapabilityResolverService } from '../../domain/services/agent-capability-resolver.service';
import type { InstructionBlock } from '../../domain/services/instruction-context';
import { AgentToolInvocationAdapter } from './agent-tool-invocation.adapter';
import type { SystemOnePendingInput, SystemOneResumeState } from './system-one-engine.adapter';
import { SystemOneEngineAdapter } from './system-one-engine.adapter';
import type { ChoiceRequest } from './typesafe-choice.codec';

export type SystemOneChatInput = {
  agent: AgentEntity;
  model: ModelEntity;
  userSettings: UserSettingsEntity;
  userPrompt: string;
  systemPrompt?: string;
  instructionBlocks?: InstructionBlock[];
  userMessages?: string[];
  projectId?: UUID | null;
  conversationId: UUID;
  generationRunId: UUID;
  workspaceRoot?: string;
  signal?: AbortSignal;
  onProviderRequest?: () => Promise<void> | void;
  onInputRequest?: (pending: SystemOnePendingInput) => Promise<{ version: number }>;
  awaitInput?: (pending: SystemOnePendingInput) => Promise<Record<string, unknown>>;
  resume?: SystemOneResumeState;
  onToolLifecycle?: (event: ToolLifecycleEvent) => Promise<void> | void;
};

/** Connects a normal model attempt to the TypeSafe decision endpoint and the Agent's live Tool catalog. */
@Injectable()
export class SystemOneChatAdapter {
  constructor(
    private readonly capabilities: AgentCapabilityResolverService,
    private readonly toolSetBuilder: ToolSetBuilderContract,
    private readonly advisors: AdvisorExecutorContract,
    private readonly subagents: SubagentExecutorContract,
    @Optional() private readonly hookConfigurations?: HookConfigurationRepository,
  ) {}

  run(input: SystemOneChatInput): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const delegate = new AgentToolInvocationAdapter(this.advisors, this.subagents);
    const resolvePermissions = () => this.capabilities.resolve(input.agent.id, input.projectId ?? undefined);
    const resolveTools = async () => {
      const { toolPermissions, skills } = await resolvePermissions();
      const advisorAgents = toolPermissions
        .filter((permission) => permission.kind === ToolCallPermissionKind.ADVISOR && permission.advisorAgentId)
        .map((permission) => ({ id: permission.advisorAgentId as string, name: permission.advisorAgent?.name ?? 'advisor', policy: permission.advisorPolicy }));
      const names = advisorToolNamesFor(advisorAgents);
      const advisorBindings = Object.fromEntries(
        advisorAgents.flatMap((advisor) => {
          const name = names.get(advisor.id);
          return name ? [[name, { advisorAgentId: advisor.id, advisorName: advisor.name, advisorPolicy: advisor.policy }]] : [];
        }),
      );
      const toolAfterPlan = this.hookConfigurations ? await resolveProjectToolAfterPlan(this.hookConfigurations, input.projectId ?? undefined) : undefined;
      return this.toolSetBuilder.buildToolSet(toolPermissions, {
        engineCapabilities: { engineKind: 'traditional', supportsTools: true, supportsStructuredToolResults: true },
        toolUseMode: input.agent.toolUseMode ?? AgentCapabilityMode.DIRECT,
        skillUseMode: input.agent.skillUseMode,
        mcpUseMode: input.agent.mcpUseMode,
        toolExecutionMode: input.agent.toolExecutionMode ?? ToolExecutionMode.SYNC,
        workspaceCwd: input.workspaceRoot,
        skillRefs: skills.map((skill) => skill.id),
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
        advisorBindings,
        conversationId: input.conversationId,
        agentId: input.agent.id,
        projectId: input.projectId ?? undefined,
        generationRunId: input.generationRunId,
        abortSignal: input.signal,
        toolAfterPlan,
      });
    };
    const choice = async (request: ChoiceRequest, signal?: AbortSignal): Promise<unknown> => {
      const key = input.model.provider?.apiKey?.trim();
      const fields = input.model.provider?.authFields ?? [];
      if (!key && !fields.length) throw new Error('TYPESAFE_API_KEY_REQUIRED');
      await input.onProviderRequest?.();
      const baseUrl = (input.model.provider?.baseUrl || 'https://api.typesafe.ai').replace(/\/$/, '').replace(/\/v1$/, '');
      const endpoint = new URL(`${baseUrl}/v1/systemone`);
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (key) headers.authorization = `Bearer ${key}`;
      for (const field of fields) {
        const value = `${field.prefix ?? ''}${field.value}`;
        if (field.target === AuthFieldTarget.HEADER) headers[field.name] = value;
        if (field.target === AuthFieldTarget.QUERY) endpoint.searchParams.set(field.name, value);
      }
      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(request),
        signal,
      });
      if (!response.ok) throw new Error(`TYPESAFE_HTTP_${response.status}`);
      return response.json();
    };
    return new SystemOneEngineAdapter().run({
      model: input.model.name,
      systemPrompt: input.systemPrompt,
      instructionBlocks: input.instructionBlocks,
      userMessages: input.userMessages ?? [input.userPrompt],
      defaultResponses: input.agent.defaultResponses ?? [],
      resolveTools,
      choice,
      signal: input.signal,
      workspaceRoot: input.workspaceRoot,
      onInputRequest: input.onInputRequest,
      awaitInput: input.awaitInput,
      resume: input.resume,
      onToolLifecycle: input.onToolLifecycle,
      invokeAgentTool: async (toolName, args) => {
        const { toolPermissions } = await resolvePermissions();
        const advisors = toolPermissions
          .filter((permission) => permission.kind === ToolCallPermissionKind.ADVISOR && permission.advisorAgentId)
          .map((permission) => ({
            id: permission.advisorAgentId as string,
            name: permission.advisorAgent?.name ?? 'advisor',
            policy: permission.advisorPolicy,
          }));
        const names = advisorToolNamesFor(advisors);
        const advisorBindings = Object.fromEntries(
          advisors.flatMap((advisor) => {
            const name = names.get(advisor.id);
            return name ? [[name, { advisorAgentId: advisor.id, advisorName: advisor.name, advisorPolicy: advisor.policy }]] : [];
          }),
        );
        const stream = delegate.invoke({
          toolName,
          input: args,
          agent: input.agent,
          model: input.model,
          userSettings: input.userSettings,
          abortSignal: input.signal,
          executionContext: {
            projectId: input.projectId ?? undefined,
            conversationId: input.conversationId,
            generationRunId: input.generationRunId,
            currentDepth: 0,
            maxDepth: 3,
          },
          advisorBindings,
        });
        let next = await stream.next();
        while (!next.done) next = await stream.next();
        return next.value;
      },
    });
  }
}
