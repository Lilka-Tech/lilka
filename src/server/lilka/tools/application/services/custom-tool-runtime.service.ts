import { spawn } from 'node:child_process';
import { promises as dns } from 'node:dns';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import Ajv from 'ajv';
import type { Repository } from 'typeorm';
import { Agent, fetch as pinnedFetch } from 'undici/index.js';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { decryptToken } from '@/server/lilka/oauth-connections/domain/services/token-encryption.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { McpToolClientContract } from '@/server/lilka/tools/domain/contracts/mcp-tool-client.contract';
import {
  CustomToolApprovalEntity,
  CustomToolExecutionTraceEntity,
  CustomToolMcpBindingEntity,
  CustomToolSecretEntity,
} from '@/server/lilka/tools/domain/entities/custom-tool-support.entities';
import { ToolEntity } from '@/server/lilka/tools/domain/entities/tool.entity';
import type { CustomToolResolution, ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import { isNonPublicAddress } from '@/server/shared/helpers/public-network-address.helper';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { serverMessage } from '@/server/shared/i18n/server-messages';
import { assertSystem2Allowed } from '@/server/shared/modules/ai/system2-execution-policy';
import type { CustomToolExecutor, ToolPermissionManifest } from '@/server/shared/schemas/custom-tool.schema';
import { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';

const CUSTOM_TOOL_GROUP = 'custom_tools';
type EnforcementObserver = (enforcement: 'enforced' | 'degraded') => void;
type ExecutionIdentity = { source: 'agent' | 'workshop' | 'composition'; actor: string | null };

@Injectable()
export class CustomToolRuntimeService {
  private readonly activeExecutions = new Map<string, number>();
  constructor(
    @InjectRepository(ProjectEntity) private readonly projects: Repository<ProjectEntity>,
    @InjectRepository(ToolEntity) private readonly tools: Repository<ToolEntity>,
    @InjectRepository(CustomToolSecretEntity) private readonly secrets: Repository<CustomToolSecretEntity>,
    @InjectRepository(CustomToolMcpBindingEntity) private readonly bindings: Repository<CustomToolMcpBindingEntity>,
    @InjectRepository(McpEntity) private readonly mcps: Repository<McpEntity>,
    @Inject(McpToolClientContract) private readonly mcpClient: McpToolClientContract,
    @Inject(WorkspaceCommandSafetyService) private readonly workspaceSafety: WorkspaceCommandSafetyService,
    @InjectRepository(CustomToolExecutionTraceEntity) private readonly traces: Repository<CustomToolExecutionTraceEntity>,
    @Optional() @InjectRepository(CustomToolApprovalEntity) private readonly approvals?: Repository<CustomToolApprovalEntity>,
  ) {}

  async readiness(entity: ToolEntity, activeProjectId?: string): Promise<CustomToolResolution> {
    if (!entity.projectId || entity.projectId !== activeProjectId) {
      return {
        available: false,
        status: 'unavailable',
        reasonCode: 'CUSTOM_TOOL_PROJECT_SCOPE_MISMATCH',
        reason: serverMessage('errors.tools.permissionIsOutsideTheExecutionProjectTool'),
      };
    }
    const metadata = {
      ref: entity.ref ?? undefined,
      runtimeName: entity.runtimeName ?? undefined,
      version: entity.version ?? undefined,
      digest: entity.digest ?? undefined,
    };
    const unavailable = (status: string, reasonCode: string, reason: string): CustomToolResolution => ({
      ...metadata,
      available: false,
      status,
      reasonCode,
      reason,
    });
    if (entity.kind !== 'custom' || !entity.executor || !entity.ref || !entity.runtimeName || !entity.version || !entity.digest) {
      return unavailable('review-required', 'CUSTOM_TOOL_DEFINITION_INCOMPLETE', 'Definição incompleta; revise executor e identidade da revisão.');
    }
    if (entity.status !== 'ready') return unavailable(entity.status, 'CUSTOM_TOOL_NOT_READY', `Ferramenta indisponível: estado ${entity.status}.`);
    const approval = await this.approvals?.findOneBy({ projectId: entity.projectId, toolRef: entity.ref, version: entity.version, digest: entity.digest });
    if (!approval) return unavailable('review-required', 'CUSTOM_TOOL_APPROVAL_REQUIRED', 'A revisão atual precisa de aprovação de capacidades.');
    const requiredSecrets = entity.permissionManifest?.secrets ?? [];
    if (requiredSecrets.length > 0) {
      const configured = await this.secrets.find({ where: { projectId: entity.projectId, toolRef: entity.ref }, select: { name: true } });
      const names = new Set(configured.map((secret) => secret.name));
      if (requiredSecrets.some((name) => !names.has(name)))
        return unavailable('configuration-required', 'CUSTOM_TOOL_SECRET_REQUIRED', 'Configure os segredos exigidos pela ferramenta.');
    }
    if (entity.executor.type === 'mcp') {
      const binding = await this.bindings.findOneBy({ projectId: entity.projectId, toolRef: entity.ref, requirementRef: entity.executor.serverRequirementRef });
      if (!binding || !(await this.mcps.findOneBy({ id: binding.mcpId as never })))
        return unavailable('configuration-required', 'CUSTOM_TOOL_MCP_BINDING_REQUIRED', 'Vincule um servidor MCP existente à ferramenta.');
    }
    return {
      ...metadata,
      available: true,
      status: 'ready',
      reasonCode: 'CUSTOM_TOOL_READY',
      reason: serverMessage('errors.tools.revisionApprovedAndConfiguredForThisProject'),
    };
  }

  async definition(
    entity: ToolEntity,
    activeProjectId?: string,
    permittedRefs?: Set<string>,
    onResolution?: (resolution: CustomToolResolution) => void,
  ): Promise<ToolDefinition | null> {
    const resolution = await this.readiness(entity, activeProjectId);
    onResolution?.(resolution);
    if (!resolution.available) return null;
    return {
      name: entity.runtimeName ?? entity.name,
      description: entity.description,
      group: entity.group?.slug ?? CUSTOM_TOOL_GROUP,
      parametersSchema: entity.parametersSchema ?? {
        type: 'object',
        properties: {},
      },
      execute: (args, abortSignal) => this.executeEntity(entity, args, abortSignal, permittedRefs, { source: 'agent', actor: null }),
    };
  }

  async executeByRef(projectId: string, ref: string, args: Record<string, unknown>, abortSignal?: AbortSignal): Promise<unknown> {
    const entity = await this.tools.findOne({ where: { projectId, ref } });
    if (!entity) throw new BadRequestException(`Custom tool not found: ${ref}`);
    return this.executeEntity(entity, args, abortSignal, undefined, { source: 'agent', actor: null });
  }

  async executeByRefDetailed(projectId: string, ref: string, args: Record<string, unknown>, abortSignal?: AbortSignal) {
    const entity = await this.tools.findOne({ where: { projectId, ref } });
    if (!entity) throw new BadRequestException(`Custom tool not found: ${ref}`);
    const output = await this.executeEntity(entity, args, abortSignal, undefined, { source: 'workshop', actor: 'workshop-test' });
    const trace = await this.traces.findOne({
      where: { projectId, toolRef: ref },
      order: { createdAt: 'DESC' },
    });
    return { output, trace };
  }

  listTraces(projectId: string, toolRef: string, limit = 50) {
    return this.traces.find({
      where: { projectId, toolRef },
      order: { createdAt: 'DESC' },
      take: Math.min(Math.max(limit, 1), 200),
    });
  }

  private async executeEntity(
    initialEntity: ToolEntity,
    args: Record<string, unknown>,
    abortSignal?: AbortSignal,
    permittedRefs?: Set<string>,
    identity: ExecutionIdentity = { source: 'agent', actor: null },
    observeEnforcement?: EnforcementObserver,
  ): Promise<unknown> {
    assertSystem2Allowed('opaque_custom_tool');
    let entity: ToolEntity = initialEntity;

    let executionKey: string | undefined;
    let acquired = false;
    const startedAt = Date.now();
    let enforcement = this.enforcement(entity);
    const observe: EnforcementObserver = (value) => {
      if (value === 'degraded') enforcement = 'degraded';
      observeEnforcement?.(enforcement);
    };
    observe(enforcement);
    try {
      const sourceProjectId = entity.projectId;
      if (!sourceProjectId) throw new BadRequestException('Custom tool project is required');
      const current = await this.tools.findOne({ where: { id: entity.id, projectId: sourceProjectId } });
      if (!current || current.kind !== 'custom' || current.projectId !== sourceProjectId) {
        throw new BadRequestException(`Custom tool ${entity.ref ?? entity.name} is no longer available in this project`);
      }
      if (current.version !== entity.version || current.digest !== entity.digest) {
        throw new BadRequestException(`Tool ${entity.ref ?? entity.name} revision changed after it was attached; refresh the agent toolset`);
      }
      entity = current;
      if (entity.status !== 'ready') throw new BadRequestException(`Tool ${entity.ref ?? entity.name} is ${entity.status}`);
      if (!entity.executor || !entity.projectId || !entity.ref) throw new BadRequestException('Custom tool definition is incomplete');
      if (entity.version && entity.digest && this.approvals) {
        const approval = await this.approvals.findOneBy({
          projectId: entity.projectId,
          toolRef: entity.ref,
          version: entity.version,
          digest: entity.digest,
        });
        if (!approval) throw new BadRequestException(`Tool ${entity.ref} requires capability review for this digest`);
      }
      const permissions = entity.permissionManifest ?? this.defaultPermissions();
      executionKey = `${entity.projectId}:${entity.ref}`;
      const active = this.activeExecutions.get(executionKey) ?? 0;
      if (active >= permissions.limits.maxConcurrency) throw new BadRequestException(`Tool ${entity.ref} reached its concurrency limit`);
      this.activeExecutions.set(executionKey, active + 1);
      acquired = true;
      const project = await this.projects.findOneBy({ id: entity.projectId });
      if (!project?.localFolderPath) throw new BadRequestException('Project local folder is required for custom tool execution');
      if (Buffer.byteLength(JSON.stringify(args), 'utf8') > permissions.limits.maxInputBytes)
        throw new BadRequestException('Custom tool input exceeds the declared limit');
      this.assertSchema(entity.parametersSchema, args, 'input');
      const secrets = await this.resolveSecrets(entity.projectId, entity.ref, permissions.secrets);
      const context = {
        input: args,
        steps: {} as Record<string, { output: unknown }>,
        secrets,
        permittedRefs,
      };
      const execution = await this.execute(entity.executor, permissions, project.localFolderPath, entity.projectId, entity.ref, context, abortSignal, observe);
      const result = execution.output;
      observe(execution.enforcement);
      if (entity.outputSchema) this.assertSchema(entity.outputSchema, result, 'output');
      await this.recordTrace(entity, enforcement, 'succeeded', startedAt, null, result, identity);
      return result;
    } catch (error) {
      await this.recordTrace(entity, enforcement, abortSignal?.aborted ? 'cancelled' : 'failed', startedAt, error, null, identity);
      throw error;
    } finally {
      if (acquired && executionKey) {
        const remaining = (this.activeExecutions.get(executionKey) ?? 1) - 1;
        if (remaining > 0) this.activeExecutions.set(executionKey, remaining);
        else this.activeExecutions.delete(executionKey);
      }
    }
  }

  private enforcement(entity: ToolEntity): 'enforced' | 'degraded' {
    if (entity.executor?.type !== 'script') return 'enforced';
    return 'degraded';
  }

  private async recordTrace(
    entity: ToolEntity,
    enforcement: 'enforced' | 'degraded',
    status: 'succeeded' | 'failed' | 'cancelled',
    startedAt: number,
    error: unknown,
    output: unknown,
    identity: ExecutionIdentity,
  ): Promise<void> {
    if (!entity.projectId || !entity.ref || !entity.version || !entity.digest || !entity.executor) return;
    const { projectId, ref: toolRef, version, digest, executor } = entity;
    const serialized = output === null || output === undefined ? '' : JSON.stringify(output);
    await runSerializedRepositoryWrite(this.traces, () =>
      this.traces.save(
        this.traces.create({
          projectId,
          toolRef,
          version,
          digest,
          executor: executor.type,
          enforcement,
          source: identity.source,
          actor: identity.actor,
          status,
          durationMs: Math.max(0, Date.now() - startedAt),
          attempt: 1,
          nodeId: null,
          error: error ? this.errorSummary(error) : null,
          resultSummary:
            output === null || output === undefined
              ? null
              : {
                  type: Array.isArray(output) ? 'array' : typeof output,
                  bytes: Buffer.byteLength(serialized),
                },
        }),
      ),
    );
  }

  private errorSummary(error: unknown): Record<string, unknown> {
    const response = error instanceof BadRequestException ? error.getResponse() : null;
    // Remote response bodies and exception messages can contain credentials or user input.
    // Persist only stable diagnostic fields; the execution still receives its original error.
    const details = typeof response === 'object' && response ? (response as Record<string, unknown>) : {};
    const code =
      typeof details.code === 'string' && /^(?:CUSTOM|COMPOSITION)_[A-Z0-9_]{1,80}$/.test(details.code) ? details.code : 'CUSTOM_TOOL_EXECUTION_FAILED';
    return {
      code,
      ...(Number.isInteger(details.status) && Number(details.status) >= 100 && Number(details.status) <= 599 ? { status: details.status } : {}),
    };
  }

  private async execute(
    executor: CustomToolExecutor,
    permissions: ToolPermissionManifest,
    projectRoot: string,
    projectId: string,
    toolRef: string,
    context: {
      input: Record<string, unknown>;
      steps: Record<string, { output: unknown }>;
      secrets: Record<string, string>;
      permittedRefs?: Set<string>;
    },
    abortSignal?: AbortSignal,
    observeEnforcement?: EnforcementObserver,
  ): Promise<{ output: unknown; enforcement: 'enforced' | 'degraded' }> {
    if (executor.type === 'http') return { output: await this.executeHttp(executor, permissions, context, abortSignal), enforcement: 'enforced' };
    if (executor.type === 'mcp') return { output: await this.executeMcp(executor, projectId, toolRef, context, abortSignal), enforcement: 'enforced' };
    if (executor.type === 'cognitive-runtime') {
      throw new BadRequestException(
        `Cognitive runtime tool "${executor.behaviorKey}" runs through Harness → Behaviors during agent turns; direct invocation is not supported.`,
      );
    }
    if (executor.type === 'composition') {
      let enforcement: 'enforced' | 'degraded' = 'enforced';
      const output = await this.executeComposition(executor, permissions, projectRoot, projectId, toolRef, context, abortSignal, (value) => {
        if (value === 'degraded') enforcement = 'degraded';
        observeEnforcement?.(enforcement);
      });
      return { output, enforcement };
    }

    const result = await this.executeScript(executor, permissions, projectRoot, context.input, context.secrets, abortSignal);
    return { output: result.output, enforcement: result.enforcement === 'sandboxed' ? 'enforced' : 'degraded' };
  }

  private async executeHttp(
    executor: Extract<CustomToolExecutor, { type: 'http' }>,
    permissions: ToolPermissionManifest,
    context: {
      input: Record<string, unknown>;
      steps: Record<string, { output: unknown }>;
      secrets: Record<string, string>;
      permittedRefs?: Set<string>;
    },
    abortSignal?: AbortSignal,
  ): Promise<unknown> {
    const rawUrl = this.renderString(executor.url, context);
    let url = new URL(rawUrl);
    if (url.username || url.password) throw new BadRequestException('Credentials embedded in HTTP URLs are forbidden');
    let pinnedAddress = await this.assertHttpTarget(url, permissions);
    if (!permissions.network.methods.includes(executor.method)) throw new BadRequestException(`HTTP method is not declared: ${executor.method}`);
    if (executor.allowRedirects && !permissions.network.allowRedirects)
      throw new BadRequestException('HTTP redirects are not declared by the capability manifest');
    const query = this.render(executor.query, context) as Record<string, string>;
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
    const headers = this.render(executor.headers, context) as Record<string, string>;
    for (const [name, template] of Object.entries(executor.headers))
      if (/^(authorization|proxy-authorization|x-api-key)$/i.test(name) && typeof template === 'string' && !template.includes('${{secrets.'))
        throw new BadRequestException(`Credential header ${name} must use a declared secret placeholder`);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error('Custom HTTP tool timed out')), permissions.limits.timeoutMs);
    const onAbort = () => controller.abort(abortSignal?.reason);
    abortSignal?.addEventListener('abort', onAbort, { once: true });
    try {
      let response: Response;
      let bytes: Uint8Array = new Uint8Array();
      let redirects = 0;
      for (;;) {
        const family = pinnedAddress.includes(':') ? 6 : 4;
        const dispatcher = new Agent({
          connect: {
            lookup: (_hostname, options, callback) => {
              if (options.all) callback(null, [{ address: pinnedAddress, family }]);
              else callback(null, pinnedAddress, family);
            },
          },
        });
        try {
          response = (await pinnedFetch(url, {
            method: executor.method,
            headers,
            body: executor.body === undefined || ['GET', 'HEAD'].includes(executor.method) ? undefined : JSON.stringify(this.render(executor.body, context)),
            redirect: 'manual',
            signal: controller.signal,
            dispatcher,
          })) as unknown as Response;
          if (response.status < 300 || response.status >= 400 || !response.headers.get('location')) {
            bytes = await this.readLimitedResponse(response, permissions.limits.maxOutputBytes);
          }
        } finally {
          await dispatcher.destroy();
        }
        if (response.status < 300 || response.status >= 400) break;
        if (!executor.allowRedirects) throw new BadRequestException('HTTP redirects are not allowed');
        if (redirects >= executor.maxRedirects) throw new BadRequestException('HTTP redirect limit exceeded');
        const location = response.headers.get('location');
        if (!location) break;
        url = new URL(location, url);
        if (url.username || url.password) throw new BadRequestException('Credentials embedded in redirect URLs are forbidden');
        pinnedAddress = await this.assertHttpTarget(url, permissions);
        redirects += 1;
      }
      const text = new TextDecoder().decode(bytes);
      const body =
        executor.responseType === 'binary' ? Buffer.from(bytes).toString('base64') : executor.responseType === 'json' ? JSON.parse(text || 'null') : text;
      if (!response.ok)
        throw new BadRequestException({
          code: 'CUSTOM_HTTP_STATUS',
          status: response.status,
          body,
        });
      return executor.responseType === 'binary'
        ? {
            type: 'file-data',
            data: body,
            mediaType: response.headers.get('content-type') ?? 'application/octet-stream',
            status: response.status,
          }
        : {
            status: response.status,
            headers: Object.fromEntries(response.headers.entries()),
            body,
          };
    } finally {
      clearTimeout(timeout);
      abortSignal?.removeEventListener('abort', onAbort);
    }
  }

  private async readLimitedResponse(response: Response, maxBytes: number): Promise<Uint8Array> {
    const declared = Number(response.headers.get('content-length') ?? 0);
    if (declared > maxBytes)
      throw new BadRequestException({
        code: 'CUSTOM_HTTP_OUTPUT_LIMIT',
        message: 'HTTP response exceeds the declared output limit',
      });
    if (!response.body) return new Uint8Array();
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new BadRequestException({
          code: 'CUSTOM_HTTP_OUTPUT_LIMIT',
          message: 'HTTP response exceeds the declared output limit',
        });
      }
      chunks.push(value);
    }
    const result = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      result.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return result;
  }

  private async executeMcp(
    executor: Extract<CustomToolExecutor, { type: 'mcp' }>,
    projectId: string,
    toolRef: string,
    context: {
      input: Record<string, unknown>;
      steps: Record<string, { output: unknown }>;
      secrets: Record<string, string>;
      permittedRefs?: Set<string>;
    },
    abortSignal?: AbortSignal,
  ): Promise<unknown> {
    const binding = await this.bindings.findOneBy({
      projectId,
      toolRef,
      requirementRef: executor.serverRequirementRef,
    });
    if (!binding) throw new BadRequestException(`MCP binding required: ${executor.serverRequirementRef}`);
    const mcp = await this.mcps.findOneBy({ id: binding.mcpId as never });
    if (!mcp) throw new BadRequestException(`Bound MCP no longer exists: ${executor.serverRequirementRef}`);
    const available = await this.mcpClient.listTools([mcp.name]);
    const remote = available.find((tool) => tool.mcpId === binding.mcpId && tool.sourceName === executor.remoteToolName);
    if (!remote) throw new BadRequestException(`MCP tool not found: ${executor.remoteToolName}`);
    const result = await this.mcpClient.executeTool(
      remote.name,
      (this.render(executor.input ?? context.input, context) ?? {}) as Record<string, unknown>,
      abortSignal,
      binding.mcpId,
    );
    if (result && typeof result === 'object' && (('isError' in result && result.isError === true) || ('error' in result && result.error))) {
      throw new BadRequestException({ code: 'CUSTOM_MCP_EXECUTION_FAILED', message: 'Bound MCP tool failed' });
    }
    return result;
  }

  private async executeComposition(
    executor: Extract<CustomToolExecutor, { type: 'composition' }>,
    _permissions: ToolPermissionManifest,
    _projectRoot: string,
    projectId: string,
    parentToolRef: string,
    context: {
      input: Record<string, unknown>;
      steps: Record<string, { output: unknown }>;
      secrets: Record<string, string>;
      permittedRefs?: Set<string>;
    },
    abortSignal?: AbortSignal,
    observeEnforcement?: EnforcementObserver,
  ): Promise<unknown> {
    const pending = new Map(executor.nodes.map((node) => [node.id, node]));
    const controller = new AbortController();
    const forwardAbort = () => controller.abort(abortSignal?.reason);
    abortSignal?.addEventListener('abort', forwardAbort, { once: true });
    const completed: string[] = [];
    try {
      while (pending.size) {
        const ready = [...pending.values()].filter((node) => node.dependsOn.every((dep) => dep in context.steps));
        if (!ready.length) throw new BadRequestException('Composition graph cannot make progress');
        await Promise.all(
          ready.map(async (node) => {
            if (context.permittedRefs && !context.permittedRefs.has(node.toolRef))
              throw new BadRequestException({
                code: 'COMPOSITION_TOOL_PERMISSION_DENIED',
                message: 'Composition node requires an associated ready tool',
                nodeId: node.id,
                toolRef: node.toolRef,
              });
            let lastError: unknown;
            for (let attempt = 0; attempt <= node.retries; attempt += 1) {
              try {
                const input = this.render(node.input ?? context.input, context) as Record<string, unknown>;
                const target = await this.tools.findOne({
                  where: { projectId, ref: node.toolRef },
                });
                if (!target) throw new BadRequestException(`Custom tool not found: ${node.toolRef}`);
                const output = await this.executeEntity(
                  target,
                  input,
                  controller.signal,
                  context.permittedRefs,
                  {
                    source: 'composition',
                    actor: parentToolRef,
                  },
                  observeEnforcement,
                );
                context.steps[node.id] = { output };
                pending.delete(node.id);
                completed.push(node.id);
                return;
              } catch (error) {
                lastError = error;
              }
            }
            controller.abort(lastError);
            throw new BadRequestException({
              code: 'COMPOSITION_NODE_FAILED',
              nodeId: node.id,
              completedNodes: [...completed],
              error: lastError instanceof Error ? lastError.message : String(lastError),
            });
          }),
        );
      }
      return {
        steps: context.steps,
        output: context.steps[executor.nodes.at(-1)?.id ?? '']?.output ?? null,
      };
    } finally {
      abortSignal?.removeEventListener('abort', forwardAbort);
    }
  }

  private async executeScript(
    executor: Extract<CustomToolExecutor, { type: 'script' }>,
    permissions: ToolPermissionManifest,
    projectRoot: string,
    input: Record<string, unknown>,
    secrets: Record<string, string>,
    abortSignal?: AbortSignal,
  ): Promise<{ output: unknown; stderr: string; enforcement: 'sandboxed' | 'degraded' }> {
    const root = join(tmpdir(), `lilka-custom-tool-${crypto.randomUUID()}`);
    await mkdir(root, { recursive: true });
    try {
      for (const [path, content] of Object.entries(executor.files)) {
        const target = resolve(root, path);
        if (!target.startsWith(`${resolve(root)}/`)) throw new BadRequestException(`Script path escapes package: ${path}`);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, content, { encoding: 'utf8', mode: 0o600 });
      }
      const entrypoint = resolve(root, executor.entrypoint);
      const command = executor.runtime === 'typescript' ? 'bun' : 'python3';
      const args = executor.runtime === 'typescript' ? ['run', entrypoint] : [entrypoint];
      const memoryCommand = `ulimit -v ${permissions.limits.memoryMiB * 1024}; exec ${[command, ...args].map(this.shellQuote).join(' ')}`;
      let executable = process.platform === 'linux' ? '/bin/sh' : command;
      let executableArgs = process.platform === 'linux' ? ['-c', memoryCommand] : args;
      let enforcement: 'sandboxed' | 'degraded' = 'degraded';
      if (process.platform === 'darwin') {
        const sandbox = this.workspaceSafety.sandboxProcess(projectRoot);
        const sandboxedExecutable = executable;
        executable = sandbox.shell;
        executableArgs = [...sandbox.args, sandboxedExecutable, ...executableArgs];
        // The macOS profile restricts filesystem writes/reads, but it cannot
        // faithfully enforce the declared host allowlist or subprocess bit.
        // Keep the aggregate status honest until every capability is enforced.
        enforcement = 'degraded';
      }
      const result = await this.spawnJson(
        executable,
        executableArgs,
        root,
        input,
        { ...secrets },
        permissions.limits.timeoutMs,
        permissions.limits.maxOutputBytes,
        abortSignal,
      );
      return { ...result, enforcement };
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }

  private spawnJson(
    command: string,
    args: string[],
    cwd: string,
    input: unknown,
    secrets: Record<string, string>,
    timeoutMs: number,
    maxBytes: number,
    abortSignal?: AbortSignal,
  ): Promise<{ output: unknown; stderr: string }> {
    return new Promise((resolvePromise, reject) => {
      if (abortSignal?.aborted) {
        reject(new BadRequestException({ code: 'CUSTOM_SCRIPT_CANCELLED', message: 'Script execution was cancelled' }));
        return;
      }
      const environment = Object.fromEntries([['PATH', process.env.PATH ?? ''], ['LANG', process.env.LANG ?? 'en_US.UTF-8'], ...Object.entries(secrets)]);
      const child = spawn(command, args, {
        cwd,
        env: environment,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      });
      let stdout = Buffer.alloc(0);
      let stderr = Buffer.alloc(0);
      let exceeded = false;
      let timedOut = false;
      const collect = (current: Buffer, chunk: Buffer) => {
        const next = Buffer.concat([current, chunk]);
        if (next.byteLength > maxBytes) {
          exceeded = true;
          this.killProcessTree(child.pid, 'SIGKILL');
        }
        return next.subarray(0, maxBytes);
      };
      child.stdout.on('data', (chunk: Buffer) => (stdout = collect(stdout, chunk)));
      child.stderr.on('data', (chunk: Buffer) => (stderr = collect(stderr, chunk)));
      const timer = setTimeout(() => {
        timedOut = true;
        this.killProcessTree(child.pid, 'SIGKILL');
      }, timeoutMs);
      const abort = () => this.killProcessTree(child.pid, 'SIGTERM');
      abortSignal?.addEventListener('abort', abort, { once: true });
      child.on('error', reject);
      child.on('close', (code) => {
        clearTimeout(timer);
        abortSignal?.removeEventListener('abort', abort);
        if (exceeded)
          return reject(
            new BadRequestException({
              code: 'CUSTOM_SCRIPT_OUTPUT_LIMIT',
              message: 'Script output exceeded the declared limit',
            }),
          );
        if (timedOut)
          return reject(
            new BadRequestException({
              code: 'CUSTOM_SCRIPT_TIMEOUT',
              message: 'Script exceeded the declared timeout',
            }),
          );
        if (abortSignal?.aborted)
          return reject(
            new BadRequestException({
              code: 'CUSTOM_SCRIPT_CANCELLED',
              message: 'Script execution was cancelled',
            }),
          );
        if (code !== 0) return reject(new BadRequestException(`Script exited with code ${code}: ${this.redact(stderr.toString(), secrets)}`));
        try {
          resolvePromise({
            output: JSON.parse(stdout.toString() || 'null'),
            stderr: this.redact(stderr.toString(), secrets),
          });
        } catch {
          reject(new BadRequestException('Script stdout must contain exactly one JSON value'));
        }
      });
      child.stdin.end(JSON.stringify(input));
    });
  }

  private killProcessTree(pid: number | undefined, signal: NodeJS.Signals): void {
    if (!pid) return;
    try {
      process.kill(process.platform === 'win32' ? pid : -pid, signal);
    } catch {
      // The process may have exited between the timeout/cancellation and kill.
    }
  }

  private shellQuote(value: string): string {
    return `'${value.replaceAll("'", `'"'"'`)}'`;
  }

  private async assertHttpTarget(url: URL, permissions: ToolPermissionManifest): Promise<string> {
    if (!['http:', 'https:'].includes(url.protocol)) throw new BadRequestException('Only HTTP and HTTPS are supported');
    if (!permissions.network.protocols.includes(url.protocol.slice(0, -1) as 'http' | 'https'))
      throw new BadRequestException(`Network protocol is not declared: ${url.protocol}`);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !permissions.network.hosts.some((value) => {
        const allowed = value.toLowerCase().replace(/^\[|\]$/g, '');
        return allowed === host || (allowed.startsWith('*.') && host.endsWith(allowed.slice(1)));
      })
    )
      throw new BadRequestException(`Network host is not declared: ${host}`);
    const addresses = isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((item) => item.address);
    if (!permissions.network.allowPrivate && addresses.some((address) => this.isPrivateAddress(address)))
      throw new BadRequestException(`Private network target is blocked: ${host}`);
    const pinned = addresses[0];
    if (!pinned) throw new BadRequestException(`Network host did not resolve: ${host}`);
    return pinned;
  }

  private isPrivateAddress(address: string): boolean {
    return isNonPublicAddress(address);
  }

  private async resolveSecrets(projectId: string, toolRef: string, required: string[]): Promise<Record<string, string>> {
    const rows = await this.secrets.find({ where: { projectId, toolRef } });
    const values = Object.fromEntries(rows.map((row) => [row.name, decryptToken(row.encryptedValue)]));
    const missing = required.filter((name) => !values[name]);
    if (missing.length) throw new BadRequestException(`Required custom tool secrets are not configured: ${missing.join(', ')}`);
    return values;
  }

  private render(
    value: unknown,
    context: {
      input: Record<string, unknown>;
      steps: Record<string, { output: unknown }>;
      secrets: Record<string, string>;
    },
  ): unknown {
    if (typeof value === 'string') return this.renderString(value, context);
    if (Array.isArray(value)) return value.map((item) => this.render(item, context));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, this.render(item, context)]));
    return value;
  }

  private renderString(
    value: string,
    context: {
      input: Record<string, unknown>;
      steps: Record<string, { output: unknown }>;
      secrets: Record<string, string>;
    },
  ): string {
    const exact = value.match(/^\$(input|steps)(?:\.(.+))?$/);
    if (exact) return String(this.readPath(exact[1] === 'input' ? context.input : context.steps, exact[2] ?? '') ?? '');
    return value
      .replace(/\$\{\{secrets\.([A-Z][A-Z0-9_]*)\}\}/g, (_match, name: string) => context.secrets[name] ?? '')
      .replace(/\$\{(input|steps)\.([^}]+)\}/g, (_match, root: string, path: string) =>
        String(this.readPath(root === 'input' ? context.input : context.steps, path) ?? ''),
      );
  }

  private readPath(root: unknown, path: string): unknown {
    return path
      .split('.')
      .filter(Boolean)
      .reduce<unknown>((current, part) => (current && typeof current === 'object' ? (current as Record<string, unknown>)[part] : undefined), root);
  }

  private redact(value: string, secrets: Record<string, string>): string {
    return Object.values(secrets)
      .filter(Boolean)
      .reduce((text, secret) => text.replaceAll(secret, '[REDACTED]'), value)
      .slice(0, 64_000);
  }

  private defaultPermissions(): ToolPermissionManifest {
    return {
      network: {
        hosts: [],
        protocols: ['https'],
        methods: ['GET'],
        allowRedirects: false,
        allowPrivate: false,
      },
      filesystem: 'none',
      subprocess: false,
      secrets: [],
      limits: {
        timeoutMs: 30_000,
        memoryMiB: 256,
        maxInputBytes: 1024 * 1024,
        maxOutputBytes: 1024 * 1024,
        maxConcurrency: 1,
      },
    };
  }

  private assertSchema(schema: Record<string, unknown>, value: unknown, boundary: 'input' | 'output'): void {
    try {
      const validate = new Ajv({ allErrors: true, strict: false }).compile(schema);
      if (!validate(value))
        throw new BadRequestException({
          code: `CUSTOM_TOOL_${boundary.toUpperCase()}_SCHEMA`,
          message: `Custom tool ${boundary} does not match the approved schema`,
          errors: validate.errors,
        });
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException(`Invalid custom tool ${boundary} schema: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
