import { spawn } from 'node:child_process';
import { readdir, readFile, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { parseDocument } from 'yaml';
import type { CloudManifest } from '@/server/apps/coding-agents/cloud/domain/cloud-manifest';
import type { CloudToolAdapter } from '@/server/apps/coding-agents/cloud/domain/cloud-runtime';
import { EgressPolicyService } from '@/server/apps/coding-agents/cloud/domain/services/egress-policy.service';
import { safeHarnessJoin } from '@/server/shared/cloud/safe-harness-tar';
import {
  type CustomToolExecutor,
  type ToolArtifactV1,
  ToolArtifactV1Schema,
  ToolPackArtifactV1Schema,
  type ToolPermissionManifest,
} from '@/server/shared/schemas/custom-tool.schema';

export const CLOUD_HARNESS_BUILTIN_SHELL_TOOL = 'run_shell' as const;
export const CLOUD_HARNESS_BUILTIN_HTTP_TOOL = 'http_request' as const;
export const CLOUD_HARNESS_BUILTIN_WEB_SEARCH_TOOL = 'web_search' as const;
export const CLOUD_HARNESS_BUILTIN_WEB_FETCH_TOOL = 'web_fetch' as const;

type HarnessToolDefinition = {
  artifact: ToolArtifactV1;
  toolDirectory: string;
};

type ToolExecutionContext = {
  input: Record<string, unknown>;
  steps: Record<string, { output: unknown }>;
  secrets: Record<string, string>;
};

export type CloudHarnessToolRegistryInput = {
  workspaceRoot: string;
  manifest: CloudManifest;
  secrets: Record<string, string>;
};

@Injectable()
export class CloudHarnessToolRegistry {
  constructor(private readonly egress: EgressPolicyService) {}

  async load(input: CloudHarnessToolRegistryInput): Promise<Map<string, CloudToolAdapter>> {
    const definitions = await this.loadDefinitions(input.workspaceRoot);
    const tools = new Map<string, CloudToolAdapter>();
    const allowedHosts = input.manifest.network?.allowHosts ?? [];
    const workspaceWritable = input.manifest.filesystem?.writable ?? false;

    for (const name of input.manifest.tools ?? []) {
      if (name === CLOUD_HARNESS_BUILTIN_SHELL_TOOL) {
        this.registerTool(tools, name, this.shellAdapter(input.workspaceRoot, workspaceWritable));
        continue;
      }
      if (name === CLOUD_HARNESS_BUILTIN_HTTP_TOOL) {
        this.registerTool(tools, name, this.httpRequestAdapter(allowedHosts));
        continue;
      }
      if (name === CLOUD_HARNESS_BUILTIN_WEB_SEARCH_TOOL) {
        this.registerTool(tools, name, this.webSearchAdapter(allowedHosts));
        continue;
      }
      if (name === CLOUD_HARNESS_BUILTIN_WEB_FETCH_TOOL) {
        this.registerTool(tools, name, this.webFetchAdapter(allowedHosts));
        continue;
      }
      const definition = definitions.get(name);
      if (!definition) throw new Error(`Harness tool is unavailable: ${name}`);
      const adapter = this.customAdapter(definition, {
        workspaceRoot: input.workspaceRoot,
        allowedHosts,
        secrets: input.secrets,
        workspaceWritable,
      });
      this.registerTool(tools, name, adapter);
      if (definition.artifact.ref !== name) this.registerTool(tools, definition.artifact.ref, adapter);
      if (definition.artifact.runtimeName !== name) this.registerTool(tools, definition.artifact.runtimeName, adapter);
    }

    return tools;
  }

  private registerTool(tools: Map<string, CloudToolAdapter>, name: string, adapter: CloudToolAdapter): void {
    if (!tools.has(name)) tools.set(name, adapter);
  }

  private async loadDefinitions(workspaceRoot: string): Promise<Map<string, HarnessToolDefinition>> {
    const manifest = await this.readYaml(safeHarnessJoin(workspaceRoot, 'manifest.yaml'), 'manifest.yaml');
    const resources = (manifest.resources as Record<string, Array<{ id: string; path: string }>> | undefined) ?? {};
    const definitions = new Map<string, HarnessToolDefinition>();

    for (const entry of resources.tool ?? []) {
      const entryPath = safeHarnessJoin(workspaceRoot, entry.path);
      const document = await this.readYaml(entryPath, entry.path);
      const artifact = this.parseEmbeddedArtifact(document, entry.path);
      const toolDirectory = entry.path.slice(0, entry.path.lastIndexOf('/'));
      this.indexDefinition(definitions, { artifact, toolDirectory });
    }

    for (const entry of resources['tool-pack'] ?? []) {
      const entryPath = safeHarnessJoin(workspaceRoot, entry.path);
      const document = await this.readYaml(entryPath, entry.path);
      const pack = ToolPackArtifactV1Schema.parse(this.unwrapArtifact(document, entry.path));
      for (const artifact of pack.tools) {
        const toolDirectory = entry.path.slice(0, entry.path.lastIndexOf('/'));
        this.indexDefinition(definitions, { artifact, toolDirectory });
      }
    }

    return definitions;
  }

  private indexDefinition(definitions: Map<string, HarnessToolDefinition>, definition: HarnessToolDefinition): void {
    definitions.set(definition.artifact.ref, definition);
    definitions.set(definition.artifact.runtimeName, definition);
  }

  private parseEmbeddedArtifact(document: Record<string, unknown>, label: string): ToolArtifactV1 {
    const artifact = this.unwrapArtifact(document, label);
    return ToolArtifactV1Schema.parse(artifact);
  }

  private unwrapArtifact(document: Record<string, unknown>, label: string): unknown {
    if (document.delivery === 'embedded' && document.artifact) return document.artifact;
    if (document.schemaVersion === 1 && document.type === 'tool') return document;
    if (document.schemaVersion === 1 && document.type === 'toolPack') return document;
    throw new Error(`${label} does not contain a portable embedded tool artifact`);
  }

  private customAdapter(
    definition: HarnessToolDefinition,
    options: {
      workspaceRoot: string;
      allowedHosts: string[];
      secrets: Record<string, string>;
      workspaceWritable: boolean;
    },
  ): CloudToolAdapter {
    const { artifact } = definition;
    const permissions = artifact.permissions;
    return {
      call: async (_name, toolInput) => {
        const input = this.asRecord(toolInput);
        const context: ToolExecutionContext = { input, steps: {}, secrets: options.secrets };
        if (artifact.executor.type === 'http') {
          return this.executeHttpTool(artifact.executor, permissions, context, options.allowedHosts);
        }
        if (artifact.executor.type === 'script') {
          return this.executeScriptTool(artifact.executor, permissions, definition.toolDirectory, options.workspaceRoot, context, options.workspaceWritable);
        }
        if (artifact.executor.type === 'mcp') {
          throw new Error(`Harness tool "${artifact.ref}" uses MCP execution, which is not available in cloud harness`);
        }
        if (artifact.executor.type === 'composition') {
          throw new Error(`Harness tool "${artifact.ref}" uses composition execution, which is not available in cloud harness`);
        }
        throw new Error(`Harness tool "${artifact.ref}" uses an unsupported executor`);
      },
    };
  }

  private shellAdapter(workspaceRoot: string, workspaceWritable: boolean): CloudToolAdapter {
    return {
      call: async (_name, toolInput) => {
        if (!workspaceWritable) throw new Error('run_shell is disabled because the harness filesystem is read-only');
        const input = this.asRecord(toolInput);
        const command = typeof input.command === 'string' ? input.command.trim() : '';
        if (!command) throw new Error('run_shell requires a non-empty command');
        const cwd = await this.resolveWorkspacePath(workspaceRoot, typeof input.cwd === 'string' ? input.cwd : undefined);
        const timeoutMs = this.boundTimeout(typeof input.timeoutMs === 'number' ? input.timeoutMs : 30_000);
        return this.runShell(command, cwd, timeoutMs);
      },
    };
  }

  private webFetchAdapter(allowedHosts: string[]): CloudToolAdapter {
    return {
      call: async (_name, toolInput) => {
        const input = this.asRecord(toolInput);
        const url = typeof input.url === 'string' ? input.url.trim() : '';
        if (!url) throw new Error('web_fetch requires a url');
        const endpoint = await this.egress.assertAllowed(url, allowedHosts);
        const response = await fetch(endpoint, {
          method: 'GET',
          headers: { Accept: 'text/html', 'User-Agent': process.env.LILKA_WEB_FETCH_USER_AGENT ?? 'LilkaHarnessBot/1.0' },
          redirect: 'error',
          signal: AbortSignal.timeout(Number(process.env.LILKA_WEB_FETCH_TIMEOUT_MS ?? 20_000)),
        });
        const text = await response.text();
        if (!response.ok) throw new Error(`web_fetch failed with status ${response.status}`);
        const truncated = text.length > 32_768 ? `${text.slice(0, 32_768)}…` : text;
        return { status: response.status, body: truncated };
      },
    };
  }

  private webSearchAdapter(allowedHosts: string[]): CloudToolAdapter {
    return {
      call: async (_name, toolInput) => {
        const input = this.asRecord(toolInput);
        const query = typeof input.query === 'string' ? input.query.trim() : '';
        if (query.length < 2) throw new Error('web_search requires a query of at least 2 characters');
        const baseUrl = (process.env.LILKA_SEARXNG_BASE_URL ?? '').trim().replace(/\/$/, '');
        if (!baseUrl) {
          throw new Error('web_search in cloud harness requires LILKA_SEARXNG_BASE_URL and an allowlisted SearXNG host');
        }
        const url = new URL('/search', `${baseUrl}/`);
        url.searchParams.set('q', query);
        url.searchParams.set('format', 'json');
        const endpoint = await this.egress.assertAllowed(url.toString(), allowedHosts);
        const response = await fetch(endpoint, {
          method: 'GET',
          headers: { Accept: 'application/json', 'User-Agent': process.env.LILKA_WEB_SEARCH_USER_AGENT ?? 'LilkaHarnessBot/1.0' },
          redirect: 'error',
          signal: AbortSignal.timeout(Number(process.env.LILKA_WEB_SEARCH_TIMEOUT_MS ?? 15_000)),
        });
        const text = await response.text();
        if (!response.ok) throw new Error(`web_search failed with status ${response.status}`);
        const truncated = text.length > 32_768 ? `${text.slice(0, 32_768)}…` : text;
        return { status: response.status, body: truncated };
      },
    };
  }

  private httpRequestAdapter(allowedHosts: string[]): CloudToolAdapter {
    return {
      call: async (_name, toolInput) => {
        const input = this.asRecord(toolInput);
        const url = typeof input.url === 'string' ? input.url : '';
        if (!url) throw new Error('http_request requires a url');
        const method = typeof input.method === 'string' ? input.method.toUpperCase() : 'GET';
        const headers = this.asStringRecord(input.headers);
        const body = typeof input.body === 'string' ? input.body : undefined;
        const endpoint = await this.egress.assertAllowed(url, allowedHosts);
        const response = await fetch(endpoint, {
          method,
          headers,
          body: method === 'GET' || method === 'HEAD' ? undefined : body,
          redirect: 'error',
          signal: AbortSignal.timeout(30_000),
        });
        const text = await response.text();
        const truncated = text.length > 32_768 ? `${text.slice(0, 32_768)}…` : text;
        return { status: response.status, body: truncated };
      },
    };
  }

  private async executeHttpTool(
    executor: Extract<CustomToolExecutor, { type: 'http' }>,
    permissions: ToolPermissionManifest,
    context: ToolExecutionContext,
    allowedHosts: string[],
  ): Promise<unknown> {
    const rawUrl = this.renderString(executor.url, context);
    const query = this.render(executor.query, context) as Record<string, string>;
    const headers = this.render(executor.headers, context) as Record<string, string>;
    const url = new URL(rawUrl);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
    const hosts = this.resolveHttpHosts(allowedHosts, permissions.network.hosts);
    const endpoint = await this.egress.assertAllowed(url.toString(), hosts);
    if (!permissions.network.methods.includes(executor.method)) {
      throw new Error(`HTTP method is not declared for harness tool: ${executor.method}`);
    }
    const response = await fetch(endpoint, {
      method: executor.method,
      headers,
      body: executor.body === undefined || ['GET', 'HEAD'].includes(executor.method) ? undefined : JSON.stringify(this.render(executor.body, context)),
      redirect: 'error',
      signal: AbortSignal.timeout(permissions.limits.timeoutMs),
    });
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > permissions.limits.maxOutputBytes) {
      throw new Error('HTTP response exceeds the declared output limit');
    }
    const text = new TextDecoder().decode(bytes);
    const body =
      executor.responseType === 'binary' ? Buffer.from(bytes).toString('base64') : executor.responseType === 'json' ? this.parseJsonBody(text) : text;
    if (!response.ok) throw new Error(`HTTP tool failed with status ${response.status}`);
    return executor.responseType === 'binary'
      ? { type: 'file-data', data: body, mediaType: response.headers.get('content-type') ?? 'application/octet-stream', status: response.status }
      : { status: response.status, headers: Object.fromEntries(response.headers.entries()), body };
  }

  private async executeScriptTool(
    executor: Extract<CustomToolExecutor, { type: 'script' }>,
    permissions: ToolPermissionManifest,
    toolDirectory: string,
    workspaceRoot: string,
    context: ToolExecutionContext,
    workspaceWritable: boolean,
  ): Promise<unknown> {
    if (!permissions.subprocess) throw new Error('Script tool subprocess permission is not enabled');
    if (!workspaceWritable && permissions.filesystem === 'write') {
      throw new Error('Script write is blocked because the harness filesystem is read-only');
    }
    const files = await this.loadScriptFiles(join(workspaceRoot, toolDirectory), executor);
    const runtimeRoot = await this.materializeScriptFiles(files);
    try {
      const entrypoint = resolve(runtimeRoot, executor.entrypoint);
      if (!entrypoint.startsWith(`${resolve(runtimeRoot)}/`)) throw new Error('Script entrypoint escapes the tool package');
      const command = executor.runtime === 'typescript' ? 'bun' : 'python3';
      const args = executor.runtime === 'typescript' ? ['run', entrypoint] : [entrypoint];
      const cwd = permissions.filesystem === 'none' || (!workspaceWritable && permissions.filesystem !== 'write') ? runtimeRoot : workspaceRoot;
      const subprocessSecrets = this.resolveSubprocessSecrets(permissions, context.secrets);
      const result = await this.spawnJson(
        command,
        args,
        cwd,
        context.input,
        subprocessSecrets,
        permissions.limits.timeoutMs,
        permissions.limits.maxOutputBytes,
      );
      return result.output;
    } finally {
      await import('node:fs/promises').then(({ rm }) => rm(runtimeRoot, { recursive: true, force: true }));
    }
  }

  private async loadScriptFiles(toolRoot: string, executor: Extract<CustomToolExecutor, { type: 'script' }>): Promise<Record<string, string>> {
    const files: Record<string, string> = { ...executor.files };
    const sourceDirectory = join(toolRoot, 'src');
    try {
      for (const relative of await this.listFilesRecursive(sourceDirectory)) {
        if (!files[relative]) files[relative] = await readFile(join(sourceDirectory, relative), 'utf8');
      }
    } catch {
      // Optional harness src/ directory.
    }
    if (!Object.keys(files).length) throw new Error('Script tool does not contain any source files');
    return files;
  }

  private async listFilesRecursive(root: string, prefix = ''): Promise<string[]> {
    const entries = await readdir(prefix ? join(root, prefix) : root, { withFileTypes: true });
    const paths: string[] = [];
    for (const entry of entries) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) paths.push(...(await this.listFilesRecursive(root, relative)));
      else if (entry.isFile()) paths.push(relative.replace(/\\/g, '/'));
    }
    return paths;
  }

  private async materializeScriptFiles(files: Record<string, string>): Promise<string> {
    const { mkdtemp, mkdir, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const root = await mkdtemp(join(tmpdir(), 'lilka-cloud-tool-'));
    for (const [path, content] of Object.entries(files)) {
      const target = resolve(root, path);
      if (!target.startsWith(`${resolve(root)}/`)) throw new Error(`Script path escapes package: ${path}`);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, content, { encoding: 'utf8', mode: 0o600 });
    }
    return root;
  }

  private async runShell(command: string, cwd: string, timeoutMs: number): Promise<Record<string, unknown>> {
    return new Promise((resolvePromise, reject) => {
      const child = spawn('/bin/sh', ['-c', command], { cwd, env: { PATH: process.env.PATH ?? '', LANG: process.env.LANG ?? 'en_US.UTF-8' } });
      let output = '';
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, timeoutMs);
      child.stdout.on('data', (chunk: Buffer) => {
        output = `${output}${chunk.toString()}`.slice(0, 256_000);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        output = `${output}${chunk.toString()}`.slice(0, 256_000);
      });
      child.on('error', reject);
      child.on('close', (exitCode, signal) => {
        clearTimeout(timer);
        resolvePromise({ output, exitCode: exitCode ?? 1, signal: signal ?? null, timedOut });
      });
    });
  }

  private spawnJson(
    command: string,
    args: string[],
    cwd: string,
    input: Record<string, unknown>,
    secrets: Record<string, string>,
    timeoutMs: number,
    maxBytes: number,
  ): Promise<{ output: unknown }> {
    return new Promise((resolvePromise, reject) => {
      const environment = Object.fromEntries([['PATH', process.env.PATH ?? ''], ['LANG', process.env.LANG ?? 'en_US.UTF-8'], ...Object.entries(secrets)]);
      const child = spawn(command, args, { cwd, env: environment, stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = Buffer.alloc(0);
      let stderr = Buffer.alloc(0);
      let exceeded = false;
      let timedOut = false;
      const collect = (current: Buffer, chunk: Buffer) => {
        const next = Buffer.concat([current, chunk]);
        if (next.byteLength > maxBytes) {
          exceeded = true;
          child.kill('SIGKILL');
        }
        return next.subarray(0, maxBytes);
      };
      child.stdout.on('data', (chunk: Buffer) => {
        stdout = collect(stdout, chunk);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr = collect(stderr, chunk);
      });
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, timeoutMs);
      child.on('error', reject);
      child.on('close', (code) => {
        clearTimeout(timer);
        if (exceeded) return reject(new Error('Script output exceeded the declared limit'));
        if (timedOut) return reject(new Error('Script exceeded the declared timeout'));
        if (code !== 0) return reject(new Error(`Script exited with code ${code}: ${stderr.toString().slice(0, 4_000)}`));
        try {
          resolvePromise({ output: JSON.parse(stdout.toString() || 'null') });
        } catch {
          reject(new Error('Script stdout must contain exactly one JSON value'));
        }
      });
      child.stdin.end(JSON.stringify(input));
    });
  }

  private async resolveWorkspacePath(workspaceRoot: string, relative?: string): Promise<string> {
    const root = await realpath(workspaceRoot);
    if (!relative?.trim()) return root;
    const target = resolve(root, relative);
    const canonical = await realpath(target);
    if (!canonical.startsWith(`${root}/`) && canonical !== root) {
      throw new Error('Shell cwd escapes the harness workspace');
    }
    return canonical;
  }

  private resolveHttpHosts(allowedHosts: string[], declaredHosts: string[]): string[] {
    if (!declaredHosts.length) return [...allowedHosts].sort();
    const allowed = new Set(allowedHosts);
    const hosts = [...new Set(declaredHosts.filter((host) => allowed.has(host)))].sort();
    if (!hosts.length) throw new Error('Tool HTTP hosts are not allowed by manifest network policy');
    return hosts;
  }

  private resolveSubprocessSecrets(permissions: ToolPermissionManifest, secrets: Record<string, string>): Record<string, string> {
    const scoped: Record<string, string> = {};
    for (const name of permissions.secrets ?? []) {
      const value = secrets[name];
      if (!value) throw new Error(`Missing declared secret for script tool: ${name}`);
      scoped[name] = value;
    }
    return scoped;
  }

  private parseJsonBody(text: string): unknown {
    try {
      return JSON.parse(text || 'null');
    } catch {
      throw new Error('HTTP tool returned invalid JSON');
    }
  }

  private boundTimeout(value: number): number {
    return Math.min(Math.max(value, 1_000), 120_000);
  }

  private asRecord(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Tool input must be an object');
    return value as Record<string, unknown>;
  }

  private asStringRecord(value: unknown): Record<string, string> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, item]) => typeof item === 'string')
        .map(([key, item]) => [key, item as string]),
    );
  }

  private async readYaml(path: string, label: string): Promise<Record<string, unknown>> {
    const body = await readFile(path, 'utf8');
    const document = parseDocument(body, { prettyErrors: true, strict: true });
    if (document.errors.length) throw new Error(`${label}: ${document.errors.map((error) => error.message).join('; ')}`);
    const value = document.toJS({ maxAliasCount: 0 });
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`);
    return value as Record<string, unknown>;
  }

  private render(value: unknown, context: ToolExecutionContext): unknown {
    if (typeof value === 'string') return this.renderString(value, context);
    if (Array.isArray(value)) return value.map((item) => this.render(item, context));
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, this.render(item, context)]));
    }
    return value;
  }

  private renderString(value: string, context: ToolExecutionContext): string {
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
}
