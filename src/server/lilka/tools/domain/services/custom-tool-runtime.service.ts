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
import { Agent, fetch as pinnedFetch } from 'undici';
import { McpEntity } from '@/server/lilka/mcps/domain/entities/mcp.entity';
import { decryptToken } from '@/server/lilka/oauth-connections/domain/services/token-encryption.service';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';
import type { CustomToolExecutor, ToolPermissionManifest } from '@/server/shared/schemas/custom-tool.schema';
import { WorkspaceCommandSafetyService } from '@/server/shared/services/workspace-command-safety.service';
import { McpToolClientContract } from '../contracts/mcp-tool-client.contract';
import {
  CustomToolApprovalEntity,
  CustomToolExecutionTraceEntity,
  CustomToolMcpBindingEntity,
  CustomToolSecretEntity,
} from '../entities/custom-tool-support.entities';
import { ToolEntity } from '../entities/tool.entity';

const CUSTOM_TOOL_GROUP = 'custom_tools';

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

  definition(entity: ToolEntity, activeProjectId?: string, permittedRefs?: Set<string>): ToolDefinition | null {
    if (entity.kind !== 'custom' || !entity.executor || !entity.projectId || entity.projectId !== activeProjectId) return null;
    return {
      name: entity.runtimeName ?? entity.name,
      description: entity.description,
      group: entity.group?.slug ?? CUSTOM_TOOL_GROUP,
      parametersSchema: entity.parametersSchema ?? {
        type: 'object',
        properties: {},
      },
      execute: (args, abortSignal) => this.executeEntity(entity, args, abortSignal, permittedRefs),
    };
  }

  async executeByRef(projectId: string, ref: string, args: Record<string, unknown>, abortSignal?: AbortSignal): Promise<unknown> {
    const entity = await this.tools.findOne({ where: { projectId, ref } });
    if (!entity) throw new BadRequestException(`Custom tool not found: ${ref}`);
    return this.executeEntity(entity, args, abortSignal);
  }

  async executeByRefDetailed(projectId: string, ref: string, args: Record<string, unknown>, abortSignal?: AbortSignal) {
    const entity = await this.tools.findOne({ where: { projectId, ref } });
    if (!entity) throw new BadRequestException(`Custom tool not found: ${ref}`);
    const output = await this.executeEntity(entity, args, abortSignal);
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

  private async executeEntity(entity: ToolEntity, args: Record<string, unknown>, abortSignal?: AbortSignal, permittedRefs?: Set<string>): Promise<unknown> {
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
    const executionKey = `${entity.projectId}:${entity.ref}`;
    const active = this.activeExecutions.get(executionKey) ?? 0;
    if (active >= permissions.limits.maxConcurrency) throw new BadRequestException(`Tool ${entity.ref} reached its concurrency limit`);
    this.activeExecutions.set(executionKey, active + 1);
    const startedAt = Date.now();
    const enforcement = this.enforcement(entity);
    try {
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
      const result = await this.execute(entity.executor, permissions, project.localFolderPath, entity.projectId, entity.ref, context, abortSignal);
      if (entity.outputSchema) this.assertSchema(entity.outputSchema, result, 'output');
      await this.recordTrace(entity, enforcement, 'succeeded', startedAt, null, result);
      return result;
    } catch (error) {
      await this.recordTrace(entity, enforcement, abortSignal?.aborted ? 'cancelled' : 'failed', startedAt, error, null);
      throw error;
    } finally {
      const remaining = (this.activeExecutions.get(executionKey) ?? 1) - 1;
      if (remaining > 0) this.activeExecutions.set(executionKey, remaining);
      else this.activeExecutions.delete(executionKey);
    }
  }

  private enforcement(entity: ToolEntity): 'enforced' | 'degraded' {
    if (entity.executor?.type !== 'script') return 'enforced';
    const declared = entity.compatibility?.enforcement?.[process.platform as 'darwin' | 'linux' | 'win32'];
    return declared === 'enforced' ? 'enforced' : 'degraded';
  }

  private async recordTrace(
    entity: ToolEntity,
    enforcement: 'enforced' | 'degraded',
    status: 'succeeded' | 'failed' | 'cancelled',
    startedAt: number,
    error: unknown,
    output: unknown,
  ): Promise<void> {
    if (!entity.projectId || !entity.ref || !entity.version || !entity.digest || !entity.executor) return;
    const serialized = output === null || output === undefined ? '' : JSON.stringify(output);
    await this.traces.save(
      this.traces.create({
        projectId: entity.projectId,
        toolRef: entity.ref,
        version: entity.version,
        digest: entity.digest,
        executor: entity.executor.type,
        enforcement,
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
    );
  }

  private errorSummary(error: unknown): Record<string, unknown> {
    const response = error instanceof BadRequestException ? error.getResponse() : null;
    const value =
      typeof response === 'object' && response
        ? response
        : {
            code: 'CUSTOM_TOOL_EXECUTION_FAILED',
            message: error instanceof Error ? error.message : String(error),
          };
    return JSON.parse(this.redact(JSON.stringify(value), {})) as Record<string, unknown>;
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
  ): Promise<unknown> {
    if (executor.type === 'http') return this.executeHttp(executor, permissions, context, abortSignal);
    if (executor.type === 'mcp') return this.executeMcp(executor, projectId, toolRef, context, abortSignal);
    if (executor.type === 'composition') return this.executeComposition(executor, permissions, projectRoot, projectId, context, abortSignal);
    return this.executeScript(executor, permissions, projectRoot, context.input, context.secrets, abortSignal);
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
      let redirects = 0;
      for (;;) {
        const family = pinnedAddress.includes(':') ? 6 : 4;
        const dispatcher = new Agent({
          connect: {
            lookup: (_hostname, _options, callback) => callback(null, pinnedAddress, family),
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
        } finally {
          await dispatcher.close();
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
      const bytes = await this.readLimitedResponse(response, permissions.limits.maxOutputBytes);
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
    const remote = available.find((tool) => tool.name === executor.remoteToolName || tool.name.endsWith(`__${executor.remoteToolName}`));
    if (!remote) throw new BadRequestException(`MCP tool not found: ${executor.remoteToolName}`);
    return this.mcpClient.executeTool(remote.name, (this.render(executor.input ?? context.input, context) ?? {}) as Record<string, unknown>, abortSignal);
  }

  private async executeComposition(
    executor: Extract<CustomToolExecutor, { type: 'composition' }>,
    _permissions: ToolPermissionManifest,
    _projectRoot: string,
    projectId: string,
    context: {
      input: Record<string, unknown>;
      steps: Record<string, { output: unknown }>;
      secrets: Record<string, string>;
      permittedRefs?: Set<string>;
    },
    abortSignal?: AbortSignal,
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
                const output = await this.executeEntity(target, input, controller.signal, context.permittedRefs);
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
  ): Promise<unknown> {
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
    const host = url.hostname.toLowerCase();
    if (!permissions.network.hosts.some((allowed) => allowed === host || (allowed.startsWith('*.') && host.endsWith(allowed.slice(1)))))
      throw new BadRequestException(`Network host is not declared: ${host}`);
    const addresses = isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((item) => item.address);
    if (!permissions.network.allowPrivate && addresses.some((address) => this.isPrivateAddress(address)))
      throw new BadRequestException(`Private network target is blocked: ${host}`);
    const pinned = addresses[0];
    if (!pinned) throw new BadRequestException(`Network host did not resolve: ${host}`);
    return pinned;
  }

  private isPrivateAddress(address: string): boolean {
    const normalized = address.toLowerCase();
    return (
      normalized === '::1' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe80:') ||
      /^127\./.test(normalized) ||
      /^10\./.test(normalized) ||
      /^192\.168\./.test(normalized) ||
      /^169\.254\./.test(normalized) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(normalized)
    );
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
          errors: validate.errors,
        });
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException(`Invalid custom tool ${boundary} schema: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
