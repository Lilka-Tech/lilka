import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { ConversationEntity } from '@/server/lilka/conversations/domain/entities/conversation.entity';
import { updateConversationState } from '@/server/lilka/conversations/domain/services/update-conversation-state';
import { PortableFilesystem } from '@/server/lilka/harness/portable/portable-filesystem.service';
import { PortableRootResolver } from '@/server/lilka/harness/portable/portable-root-resolver.service';
import type { ActionExecutionResult, RuntimeAction } from '@/server/lilka/hooks/application/runtime';
import { RegisteredSkillScriptCatalog, validateScriptArguments } from '@/server/lilka/hooks/outbound/actions/registered-skill-script.catalog';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { renderMemoryScopeInstructions } from '@/server/lilka/memories/domain/services/memory-context.types';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ToolCallPermissionEntity } from '@/server/lilka/tool-call-permissions/domain/entities/tool-call-permission.entity';
import { CustomToolRuntimeService } from '@/server/lilka/tools/application/services/custom-tool-runtime.service';
import { ToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { WorktreeService } from '@/server/lilka/worktrees/domain/services/worktree.service';
import { ToolCallPermissionKind } from '@/server/shared/enums/tools/tool-call-permission-kind.enum';
import { ExecHelper } from '@/server/shared/helpers/exec.helper';
import { HookActionConfigSchema } from '@/server/shared/hooks';
import { resolveAgentPromptTemplate } from '@/server/shared/hooks/agent-prompt-template';
import { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';
import type { UUID } from '@/server/shared/types/uuid';
import { FileContentContract } from '../../domain/contracts/file-content.contract';
import { KnowledgeContextContract } from '../../domain/contracts/knowledge-context.contract';
import { MemoryContextContract } from '../../domain/contracts/memory-context.contract';
import { encodeCompressionHookSelection } from '../../domain/services/compression-hook-selection';
import { HookContentStore } from '../../domain/services/hook-content-store';
import type { StableLifecycleEvent } from '../../domain/services/stable-agent-lifecycle';
import { GenerateConversationStreamUseCase } from '../../domain/use-cases/generate-conversation-stream.use-case';

@Injectable()
export class HookLifecycleActionExecutor {
  constructor(
    private readonly dataSource: DataSource,
    private readonly scripts: RegisteredSkillScriptCatalog,
    private readonly worktrees: WorktreeService,
    private readonly moduleRef: ModuleRef,
    private readonly safety: WorkspaceCommandSafetyService,
    private readonly memories: MemoryContextContract,
    private readonly knowledge: KnowledgeContextContract,
    private readonly files: FileContentContract,
    private readonly content: HookContentStore,
    private readonly tools: ToolRegistryContract,
    private readonly customTools: CustomToolRuntimeService,
    private readonly discovery: ToolDiscoveryService,
    private readonly portableRoots: PortableRootResolver,
    private readonly portableFiles: PortableFilesystem,
  ) {}

  async execute(
    action: RuntimeAction,
    event: StableLifecycleEvent,
    scope: { user: string; project: string; agent: string },
    state: Record<string, unknown>,
  ): Promise<ActionExecutionResult> {
    const config = HookActionConfigSchema.parse(action.config);
    if (config.kind === 'retrieval') {
      const context = state.context as { query?: string; cwd?: string } | undefined;
      if (config.source.id === 'agents-md')
        return this.loadAgentsInstructions(event, scope.project, context as { cwd?: string; conversationId?: string } | undefined);
      const query = config.queryTemplate.replaceAll('{{prompt}}', context?.query ?? '');
      let value = '';
      let section: 'memory' | 'knowledge' | 'files' = 'memory';
      if (config.source.id === 'user-memory' || config.source.id === 'project-memory') {
        const userMemory = config.source.id === 'user-memory';
        const bundle = await this.memories.buildContext({
          userProfileId: userMemory ? scope.user : null,
          projectId: userMemory ? null : (scope.project as UUID),
          query,
        });
        const selected = userMemory ? bundle.userMemory : bundle.projectMemory;
        value = selected ? renderMemoryScopeInstructions(selected) : '';
      } else if (config.source.id === 'knowledge' || config.source.id === 'vector') {
        section = 'knowledge';
        value = await this.knowledge.buildContext({
          agentId: scope.agent as UUID,
          projectId: scope.project as UUID,
          query,
        });
      } else if (config.source.id === 'file') {
        section = 'files';
        value = await this.files.readText(query, scope.project);
      } else throw new Error('HOOK_RETRIEVAL_SOURCE_UNAVAILABLE');
      return value
        ? {
            effects: [
              {
                type: 'context.append',
                section,
                contentRef: this.content.put(value),
              },
            ],
          }
        : {};
    }
    if (config.kind === 'command') {
      const cwd = (await this.worktrees.listProjectWorktrees(scope.project)).workspacePath;
      const sandbox = this.safety.sandboxProcess(cwd);
      const result = await ExecHelper.execFile(sandbox.shell, [...sandbox.args, ...config.argv], {
        cwd,
        timeout: config.timeoutMs,
        maxBuffer: config.outputLimit,
        abortSignal: event.signal,
        env: { ...process.env, ...sandbox.env },
      });
      if (result.exitCode !== 0) throw new Error('HOOK_PROCESS_NON_ZERO_EXIT');
      return {};
    }
    if (config.kind === 'tool') {
      const tool = await this.dataSource.getRepository(ToolEntity).findOneBy({ id: config.tool.id });
      const permitted = await this.dataSource.getRepository(ToolCallPermissionEntity).exist({
        where: {
          agentId: scope.agent as UUID,
          kind: ToolCallPermissionKind.TOOL,
          toolId: config.tool.id as UUID,
        },
      });
      if (!tool || !permitted || (tool.projectId && tool.projectId !== scope.project)) throw new Error('HOOK_TOOL_NOT_AUTHORIZED');
      const definition = tool.kind === 'custom' ? await this.customTools.definition(tool, scope.project, new Set([tool.ref ?? ''])) : this.tools.get(tool.name);
      if (!definition?.execute) throw new Error('HOOK_TOOL_UNAVAILABLE');
      const payload = JSON.parse(config.inputTemplate) as Record<string, unknown>;
      await definition.execute(payload, event.signal, {
        projectId: scope.project,
        agentId: scope.agent,
      });
      return { identity: { toolId: tool.id } };
    }
    if (config.kind === 'mcp') {
      const mcp = await this.dataSource.getRepository(McpEntity).findOneBy({ id: config.server.id as UUID });
      const permitted = await this.dataSource.getRepository(ToolCallPermissionEntity).exist({
        where: {
          agentId: scope.agent as UUID,
          kind: ToolCallPermissionKind.MCP,
          mcpId: config.server.id as UUID,
        },
      });
      if (!mcp || !permitted || (mcp.originProjectId && mcp.originProjectId !== scope.project)) throw new Error('HOOK_MCP_NOT_AUTHORIZED');
      await this.discovery.executeMcp(config.toolName, JSON.parse(config.inputTemplate) as Record<string, unknown>, [mcp.name], event.signal);
      return {};
    }
    if (config.kind === 'transform') {
      if (config.transform.id === 'compression') {
        if (event.operationKind !== 'compression') return {};
        return {
          effects: [
            {
              type: 'context.replace',
              target: 'messages',
              contentRef: this.content.put(encodeCompressionHookSelection(config.config)),
            },
          ],
        };
      }
      if (config.transform.id !== 'rtk') throw new Error('HOOK_TRANSFORM_UNAVAILABLE');
      if (event.boundary !== 'tool' || event.phase !== 'after' || event.toolName !== 'run_shell') return {};
      const output = (state.toolOutput as { output?: unknown } | undefined)?.output;
      if (typeof output !== 'string' || !output) return {};
      const filtered = await this.filterRtk(output, event.signal);
      return {
        effects: [
          {
            type: 'tool.output.patch',
            patch: [{ op: 'replace', path: '/output', value: filtered }],
          },
        ],
      };
    }
    if (config.kind === 'agent') {
      const reference = config.agent as { id: string };
      const target = await this.dataSource.getRepository(AgentEntity).findOneBy({ id: reference.id as UUID });
      if (!target || (target.scopeProjectId && target.scopeProjectId !== scope.project)) throw new Error('HOOK_AGENT_NOT_FOUND');
      const path = event.actionPath ?? [scope.agent];
      if (path.includes(reference.id) || path.length >= 8) throw new Error('HOOK_AGENT_RECURSION');
      const prompt = resolveAgentPromptTemplate(String(config.inputTemplate), event);
      const cancellation = new AbortController();
      const abort = () => cancellation.abort();
      event.signal?.addEventListener('abort', abort, { once: true });
      const timeout = setTimeout(abort, config.timeoutMs);
      const stream = this.moduleRef.get(GenerateConversationStreamUseCase, { strict: false }).execute({
        agentId: reference.id as UUID,
        projectId: scope.project as UUID,
        accountUserId: scope.user as UUID,
        userPrompt: prompt,
        lifecycleTrigger: 'child',
        parentRunId: event.runId ?? event.operationId,
        hookActionPath: [...path, reference.id],
        abortSignal: cancellation.signal,
      });
      try {
        while (!(await stream.next()).done) {
          /* Drain the normal Agent run. */
        }
      } finally {
        clearTimeout(timeout);
        event.signal?.removeEventListener('abort', abort);
      }
      return { identity: { agentId: reference.id } };
    }
    if (config.kind === 'script') {
      const reference = config.script as { id: string };
      const registration = await this.scripts.registration(reference.id);
      if (!registration || (registration.skill.originProjectId && registration.skill.originProjectId !== scope.project))
        throw new Error('HOOK_SCRIPT_NOT_FOUND');
      const resolved = await this.scripts.resolve(reference.id);
      if (!resolved) throw new Error('HOOK_SCRIPT_NOT_FOUND');
      const scriptPath = resolved.argv[0];
      if (!scriptPath) throw new Error('HOOK_SCRIPT_NOT_FOUND');
      if (!validateScriptArguments(config.args, registration.script.arguments)) throw new Error('HOOK_SCRIPT_INVALID_ARGUMENTS');
      const argv = [...resolved.argv, ...config.args];
      const cwd = (await this.worktrees.listProjectWorktrees(scope.project)).workspacePath;
      const sandbox = this.safety.sandboxProcess(cwd, [], [resolved.readRoot ?? dirname(scriptPath)]);
      const result = await ExecHelper.execFile(sandbox.shell, [...sandbox.args, ...argv], {
        cwd,
        timeout: config.timeoutMs,
        maxBuffer: config.outputLimit,
        abortSignal: event.signal,
        env: { ...process.env, ...sandbox.env },
      });
      if (result.exitCode !== 0) throw new Error('HOOK_PROCESS_NON_ZERO_EXIT');
      return {};
    }
    throw new Error('HOOK_ACTION_UNAVAILABLE');
  }

  private async loadAgentsInstructions(
    event: StableLifecycleEvent,
    projectId: string,
    context?: { cwd?: string; conversationId?: string },
  ): Promise<ActionExecutionResult> {
    if (event.operationKind !== 'assembly' || !context?.conversationId) return {};
    const conversations = this.dataSource.getRepository(ConversationEntity);
    const conversation = await conversations.findOneBy({
      id: context.conversationId as UUID,
    });
    if (!conversation) throw new Error('HOOK_CONVERSATION_NOT_FOUND');
    if (conversation.parentConversationId) {
      const inherited = conversation.sessionContext?.trim();
      return inherited
        ? {
            metadata: { fileId: null, cacheDecision: 'side-chat-inherited' },
            effects: [
              {
                type: 'context.append',
                section: 'instructions',
                contentRef: this.content.put(inherited),
              },
            ],
          }
        : { metadata: { fileId: null, cacheDecision: 'side-chat-inherited' } };
    }
    const cwd = context.cwd ?? null;
    const cached = conversation.sessionContext?.trim();
    if (cached && conversation.sessionContextCwd === cwd) {
      return {
        metadata: { fileId: `${projectId}:agents.md`, cacheDecision: 'cache-hit' },
        effects: [
          {
            type: 'context.append',
            section: 'instructions',
            contentRef: this.content.put(cached),
          },
        ],
      };
    }
    const project = await this.dataSource.getRepository(ProjectEntity).findOneBy({ id: projectId as UUID });
    if (!project) throw new Error('HOOK_PROJECT_NOT_FOUND');
    let value = '';
    let fileId: string | null = null;
    try {
      const location = await this.portableRoots.resolveForProject(project);
      fileId = `${projectId}:${location.mode}:agents.md`;
      const raw = (await this.portableFiles.readText(location.root, 'agents.md')).trim();
      value = raw ? `# ${location.mode === 'dedicated' ? 'Harness repository' : '.agents'}/agents.md\n\n${raw}` : '';
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    await updateConversationState(conversations, conversation.id, {
      sessionContext: value || null,
      sessionContextCwd: cwd,
    });
    return value
      ? {
          metadata: { fileId, cacheDecision: 'loaded' },
          effects: [
            {
              type: 'context.append',
              section: 'instructions',
              contentRef: this.content.put(value),
            },
          ],
        }
      : { metadata: { fileId, cacheDecision: 'missing' } };
  }

  private filterRtk(output: string, signal?: AbortSignal): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn('rtk', ['pipe'], {
        stdio: ['pipe', 'pipe', 'pipe'],
        signal,
      });
      let stdout = '';
      let stderr = '';
      const timeout = setTimeout(() => child.kill(), 30_000);
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        stdout += chunk;
        if (stdout.length > 10_000_000) child.kill();
      });
      child.stderr.on('data', (chunk: string) => {
        stderr += chunk;
        if (stderr.length > 10_000_000) child.kill();
      });
      child.on('error', (error) => {
        clearTimeout(timeout);
        reject(error);
      });
      child.on('close', (code) => {
        clearTimeout(timeout);
        if (code === 0) resolve(stdout);
        else reject(new Error('RTK_TRANSFORM_FAILED'));
      });
      child.stdin.end(output);
    });
  }
}
