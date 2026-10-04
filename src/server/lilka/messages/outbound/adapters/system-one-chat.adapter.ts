import { Injectable, Optional } from '@nestjs/common';
import { GUIDE_WORKSPACE_TOOL_NAMES } from '@/server/lilka/guides/outbound/guide.tools';
import { resolveProjectToolAfterPlan } from '@/server/lilka/hooks/application/runtime/tool-after-plan';
import { HookConfigurationRepository } from '@/server/lilka/hooks/domain';
import { resolveMcpExpansionBindings } from '@/server/lilka/mcps/domain/services/mcp-expansion-binding.resolver';
import { resolvePrivateMemoryPrincipal } from '@/server/lilka/memories/domain/services/private-memory-principal';
import { decisionQuestionKindsFor } from '@/server/lilka/models/domain/services/decision-question-kinds';
import { advisorToolNamesFor } from '@/server/lilka/tools/domain/services/advisor-tool-name';
import { CONVERSATION_WORKSPACE_TOOL_NAMES } from '@/server/lilka/tools/outbound/tools/lilka/conversation.tools';
import { AgentCapabilityMode } from '@/server/shared/enums/agents/agent-capability-mode.enum';
import { ToolExecutionMode } from '@/server/shared/enums/agents/tool-execution-mode.enum';
import { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { LanguageModelUsageHelper } from '@/server/shared/helpers/language-model-usage.helper';
import type {
  AssistantGenerationResult,
  AttachedSkillMetadata,
  DomainLanguageModelUsage,
  MessageStreamChunk,
} from '@/server/shared/types/message-generation.type';
import { ResolveAgentActionSurfaceExtensionsService } from '../../domain/action-surface/resolve-agent-action-surface-extensions.service';
import { AdvisorExecutorContract } from '../../domain/contracts/advisor-executor.contract';
import { AiContract } from '../../domain/contracts/ai.contract';
import { SubagentExecutorContract } from '../../domain/contracts/subagent-executor.contract';
import type { SystemOneChatInput } from '../../domain/contracts/system-one-chat.port';
import { ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { AgentCapabilityResolverService } from '../../domain/services/agent-capability-resolver.service';
import { AgentToolInvocationAdapter } from './agent-tool-invocation.adapter';
import { SystemOneEngineAdapter } from './system-one-engine.adapter';
import type { ChoiceRequest } from './typesafe-choice.codec';
import type { DecisionRequest } from './typesafe-question.codec';

export type { SystemOneChatInput } from '../../domain/contracts/system-one-chat.port';

/** Connects a normal model attempt to the TypeSafe decision endpoint and the Agent's live Tool catalog. */
@Injectable()
export class SystemOneChatAdapter {
  constructor(
    private readonly capabilities: AgentCapabilityResolverService,
    private readonly toolSetBuilder: ToolSetBuilderContract,
    private readonly advisors: AdvisorExecutorContract,
    private readonly subagents: SubagentExecutorContract,
    @Optional() private readonly hookConfigurations?: HookConfigurationRepository,
    @Optional() private readonly generationRuntime?: AiContract,
    @Optional() private readonly actionSurfaceExtensions?: ResolveAgentActionSurfaceExtensionsService,
  ) {}

  run(input: SystemOneChatInput): AsyncGenerator<MessageStreamChunk, AssistantGenerationResult, unknown> {
    const memoryPrincipal = input.memoryPrincipal ?? resolvePrivateMemoryPrincipal(input.userSettings);
    const delegate = new AgentToolInvocationAdapter(this.advisors, this.subagents);
    const supported = decisionQuestionKindsFor(input.model);
    const unavailable = input.decisionGraph?.nodes.find(
      (node) =>
        'enabled' in node && node.enabled && ['choice', 'noul', 'score'].includes(node.kind) && !supported.includes(node.kind as 'choice' | 'noul' | 'score'),
    );
    if (unavailable) throw new Error(`SYSTEM_ONE_QUESTION_UNSUPPORTED:${unavailable.id}:${unavailable.kind}`);
    const attachedSkills: AttachedSkillMetadata[] = [];
    const resolvePermissions = () => this.capabilities.resolve(input.agent.id, input.projectId ?? undefined);
    const resolveTools = async () => {
      const { toolPermissions, skills } = await resolvePermissions();
      attachedSkills.splice(
        0,
        attachedSkills.length,
        ...skills.map((skill) => ({
          id: skill.id,
          name: skill.name,
          description: skill.description,
          files: skill.files?.map((file) => ({ path: file.path })),
        })),
      );
      // Without an active project, drop tools that hard-require one (guide discovery and
      // conversation-scoped workspace tools) so the model never selects them and hits a runtime
      // "requires an active project" error. Mirrors the advisor/subagent executor guards.
      const projectId = input.projectId ?? undefined;
      const projectScopedTools = new Set<string>([...GUIDE_WORKSPACE_TOOL_NAMES, ...CONVERSATION_WORKSPACE_TOOL_NAMES]);
      const scopedPermissions = projectId
        ? toolPermissions
        : toolPermissions.filter((permission) => {
            const name = permission.tool?.name;
            return !(name && projectScopedTools.has(name));
          });
      const advisorAgents = scopedPermissions
        .filter((permission) => permission.kind === ToolCallPermissionKind.ADVISOR && permission.advisorAgentId)
        .map((permission) => ({
          id: permission.advisorAgentId as string,
          name: permission.advisorAgent?.name ?? 'advisor',
          policy: permission.advisorPolicy,
        }));
      const names = advisorToolNamesFor(advisorAgents);
      const advisorBindings = Object.fromEntries(
        advisorAgents.flatMap((advisor) => {
          const name = names.get(advisor.id);
          return name
            ? [
                [
                  name,
                  {
                    advisorAgentId: advisor.id,
                    advisorName: advisor.name,
                    advisorPolicy: advisor.policy,
                  },
                ],
              ]
            : [];
        }),
      );
      const toolAfterPlan = this.hookConfigurations ? await resolveProjectToolAfterPlan(this.hookConfigurations, projectId) : undefined;
      return this.toolSetBuilder.buildToolSet(scopedPermissions, {
        memoryPrincipal,
        engineCapabilities: {
          engineKind: 'traditional',
          supportsTools: true,
          supportsStructuredToolResults: true,
        },
        toolUseMode: AgentCapabilityMode.DIRECT,
        skillUseMode: AgentCapabilityMode.DIRECT,
        mcpUseMode: AgentCapabilityMode.DISCOVERY,
        toolExecutionMode: input.agent.toolExecutionMode ?? ToolExecutionMode.SYNC,
        workspaceCwd: input.workspaceRoot,
        skillRefs: skills.map((skill) => skill.id),
        subagentToolNames: ['spawn_subagent', 'spawn_subagent_team'],
        advisorBindings,
        conversationId: input.conversationId,
        agentId: input.agent.id,
        projectId,
        generationRunId: input.generationRunId,
        abortSignal: input.signal,
        toolAfterPlan,
      });
    };
    const choice = async (request: ChoiceRequest | DecisionRequest, signal?: AbortSignal): Promise<unknown> => {
      const key = input.model.provider?.apiKey?.trim();
      const fields = input.model.provider?.authFields ?? [];
      const baseUrl = (input.model.provider?.baseUrl || 'https://api.typesafe.ai').replace(/\/$/, '').replace(/\/v1$/, '');
      const endpoint = new URL(`${baseUrl}/v1/systemone`);
      const providerName = input.model.provider?.name ?? 'system-one';
      // The endpoint the model is actually reached on, without any auth query params.
      const reachablePath = `${baseUrl}/v1/systemone`;
      try {
        const localLaya = providerName === 'laya-local' && ['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname);
        if (!key && !fields.length && !localLaya) throw new Error('TYPESAFE_API_KEY_REQUIRED');
        await input.onProviderRequest?.();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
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
        return await response.json();
      } catch (error) {
        // A cancelled run is a normal abort, not an unreachable provider: propagate as-is.
        if (signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) throw error;
        const message = error instanceof Error ? error.message : String(error);
        // Classify into a SAFE, secret-free reason. A raw fetch rejection can embed
        // request URLs/headers, so it is never interpolated verbatim: HTTP status and
        // the missing-key code are already safe tokens; any other rejection collapses
        // to a generic "connection failed" reason (which interruptionCode() maps to
        // provider_connection_lost). The endpoint below carries no auth query params.
        const reason = message.startsWith('TYPESAFE_HTTP_')
          ? message
          : message === 'TYPESAFE_API_KEY_REQUIRED'
            ? 'TYPESAFE_API_KEY_REQUIRED'
            : 'connection failed';
        // Enrich transport/config failures so the surfaced error names the provider and
        // endpoint host/port the System 1 model was expected to answer on. A missing key,
        // a non-OK HTTP status, or a fetch rejection all mean the request never produced a
        // valid decision response and must abort the run with a clear, actionable message.
        throw new Error(`SYSTEM_ONE_PROVIDER_UNREACHABLE: ${providerName} at ${reachablePath} (${reason})`, { cause: error });
      }
    };
    let generationUsage: DomainLanguageModelUsage | undefined;
    const generationModel = input.agent.generationModel;
    const generationDelegate =
      generationModel && this.generationRuntime?.generateActionFields && generationModel.interactionKind === 'generative'
        ? {
            modelId: generationModel.id,
            generate: async (
              action: Parameters<NonNullable<AiContract['generateActionFields']>>[0]['action'],
              observations: Parameters<NonNullable<AiContract['generateActionFields']>>[0]['observations'],
            ) => {
              const response = await this.generationRuntime!.generateActionFields!({
                action,
                observations,
                model: generationModel,
                agent: input.agent,
                userSettings: input.userSettings,
                userMessages: input.userMessages ?? [input.userPrompt],
                signal: input.signal,
                onProviderRequest: input.onProviderRequest,
              });
              generationUsage = LanguageModelUsageHelper.add(generationUsage, response.usage);
              return response.fields;
            },
          }
        : undefined;
    const extensionResolver = this.actionSurfaceExtensions;
    return async function* () {
      const extensionBindings = (await extensionResolver?.resolve(input.agent.id)) ?? [];
      const { toolPermissions } = await resolvePermissions();
      const mcpExpansionBindings = resolveMcpExpansionBindings(toolPermissions);
      const stream = new SystemOneEngineAdapter().run({
        model: input.model.name,
        engineId: input.model.id,
        systemPrompt: input.systemPrompt,
        instructionBlocks: input.instructionBlocks,
        userMessages: input.userMessages ?? [input.userPrompt],
        defaultResponses: input.agent.defaultResponses ?? [],
        resolveTools,
        choice,
        ask: choice,
        onProviderExchange: input.onProviderExchange,
        signal: input.signal,
        workspaceRoot: input.workspaceRoot,
        actionSurfaceConfig: input.agent.actionSurface,
        extensionBindings,
        mcpExpansionBindings,
        attachedSkills,
        generationDelegate,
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
              return name
                ? [
                    [
                      name,
                      {
                        advisorAgentId: advisor.id,
                        advisorName: advisor.name,
                        advisorPolicy: advisor.policy,
                      },
                    ],
                  ]
                : [];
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
              userProfileId: memoryPrincipal,
              workspaceRoot: input.workspaceRoot,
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
      const result = yield* stream;
      return {
        ...result,
        usage: LanguageModelUsageHelper.add(result.usage, generationUsage),
        providerMetadata: {
          ...result.providerMetadata,
          ...(generationUsage && generationModel ? { delegatedGeneration: { modelId: generationModel.id, usage: generationUsage } } : {}),
        },
      };
    }.call(this);
  }
}
