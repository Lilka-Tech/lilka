import { type ChildProcess, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { MemoryBackendKind, MemoryStoreScopeType } from '@/server/lilka/memories/domain/memory-runtime.types';
import type { MemoryContextBundle } from '@/server/lilka/memories/domain/services/memory-context.types';
import { MemoryMcpToolPolicyService } from '@/server/lilka/memories/domain/services/memory-mcp-tool-policy.service';
import { MemoryRuntimeCatalogService } from '@/server/lilka/memories/domain/services/memory-runtime-catalog.service';
import { MemoryRuntimeInstallService } from '@/server/lilka/memories/domain/services/memory-runtime-install.service';
import { MemoryStorePathService } from '@/server/lilka/memories/domain/services/memory-store-path.service';
import { ScopedMemoryMcpGateway } from '@/server/lilka/memories/domain/services/scoped-memory-mcp-gateway.service';
import { AcpUserPromptCoordinator } from '@/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import type { AssistantGenerationResult, MessageStreamChunk } from '@/server/shared/types/message-generation.type';

const silentLogger = { info() {}, warn() {}, error() {}, debug() {}, trace() {}, fatal() {}, setContext() {} };
export const REAL_ACP_ENGINES = ['cursor', 'kiro'] as const;
export type RealAcpEngine = (typeof REAL_ACP_ENGINES)[number];

function commandFor(engine: RealAcpEngine): string {
  return engine === 'cursor' ? 'cursor-agent' : 'kiro-cli';
}

/** No credential/account output is retained in evidence. Missing engines fail an opted-in run. */
export function requireRealAcpEngine(engine: RealAcpEngine): { version: string } {
  const command = commandFor(engine);
  const version = spawnSync(command, ['--version'], { encoding: 'utf8', timeout: 15_000 });
  if (version.status !== 0) throw new Error(`${engine}: executable unavailable`);
  const auth = spawnSync(command, [engine === 'cursor' ? 'status' : 'whoami'], { encoding: 'utf8', timeout: 20_000 });
  if (auth.status !== 0 || /not logged in|not authenticated|please log|login required/i.test(`${auth.stdout}${auth.stderr}`)) {
    throw new Error(`${engine}: authenticated session unavailable`);
  }
  return { version: version.stdout.trim().slice(0, 100) };
}

class TrackedAcpProcessManager extends AcpProcessManager {
  readonly children: ChildProcess[] = [];

  override spawn(...args: Parameters<AcpProcessManager['spawn']>) {
    const process = super.spawn(...args);
    this.children.push(process.child);
    return process;
  }

  async closeAll(): Promise<void> {
    await Promise.all(
      this.children.map(async (child) => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        await new Promise<void>((resolve) => {
          const timeout = setTimeout(() => child.kill('SIGKILL'), 3_000);
          child.once('exit', () => {
            clearTimeout(timeout);
            resolve();
          });
          child.kill('SIGTERM');
        });
      }),
    );
  }
}

/** Real process + real ACP adapter. Only empty tool infrastructure is supplied. */
export async function runRealAcpPrompt(
  engine: RealAcpEngine,
  userPrompt: string,
  context?: { memoryContext?: MemoryContextBundle; knowledgeContext?: string },
) {
  const { version } = requireRealAcpEngine(engine);
  const workspace = await mkdtemp(join(tmpdir(), `lilka-cognitive-${engine}-`));
  const processes = new TrackedAcpProcessManager(silentLogger as never);
  const adapter = new AcpStreamAdapter(
    processes,
    new FileValidationService(silentLogger as never),
    {
      getSchema: () => null,
      execute: async () => {
        throw new Error('No tools authorized in the real engine prerequisite');
      },
      listAll: () => [],
      has: () => false,
    } as never,
    { get: () => undefined, getAll: () => ({}), register() {}, unregister() {}, values: () => [] } as never,
    {
      assertExecutableAllowed: () => {
        throw new Error('No commands authorized in the real engine prerequisite');
      },
    } as never,
    new AcpUserPromptCoordinator(),
    new StreamIdlePauseTracker(),
    silentLogger as never,
  );
  const agent = {
    id: randomUUID(),
    name: `Real ${engine} prerequisite`,
    systemPrompt: 'Answer the requested synthetic validation question directly. Do not use tools, inspect files, create files, or run commands.',
    acpCommand: commandFor(engine),
    acpArgs: JSON.stringify(['acp']),
    acpEnv: null,
    toolCallPermissions: [],
  } as unknown as AgentEntity;
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(new Error(`${engine}: real inference exceeded 60 seconds`)), 60_000);
  const events: MessageStreamChunk[] = [];
  let result: AssistantGenerationResult;
  const startedAt = Date.now();
  try {
    const stream = adapter.generateStream({ agent, history: [], userPrompt, workspaceCwd: workspace, abortSignal: controller.signal, ...context });
    let next = await stream.next();
    while (!next.done) {
      events.push(next.value);
      next = await stream.next();
    }
    result = next.value;
    const workspaceEntries = await readdir(workspace);
    await processes.closeAll();
    return {
      engine,
      version,
      elapsedMs: Date.now() - startedAt,
      result,
      events,
      workspaceEntries,
      spawnedProcesses: processes.children.length,
      processesExited: processes.children.every((child) => child.exitCode !== null || child.signalCode !== null),
    };
  } finally {
    clearTimeout(deadline);
    controller.abort();
    await processes.closeAll();
    await rm(workspace, { recursive: true, force: true });
  }
}

/** Real ai-memory process, distinct gateway connections, isolated on-disk state. */
export async function writeAndRecoverRealMemory<T = undefined>(
  marker: string,
  consume?: (gateway: ScopedMemoryMcpGateway, scope: { type: MemoryStoreScopeType.USER; id: string }) => Promise<T>,
) {
  const directory = await mkdtemp(join(tmpdir(), 'lilka-cognitive-memory-'));
  const runtimes = new MemoryRuntimeInstallService(silentLogger as never, new MemoryRuntimeCatalogService());
  const backend = MemoryBackendKind.OPERATIONAL;
  const installed = runtimes.resolveInstalled(backend);
  if (!installed) {
    await rm(directory, { recursive: true, force: true });
    throw new Error('Installed ai-memory runtime unavailable');
  }
  const paths = new MemoryStorePathService(join(directory, 'users'), join(directory, 'projects'));
  const createGateway = () => new ScopedMemoryMcpGateway(silentLogger as never, paths, runtimes, new MemoryMcpToolPolicyService());
  let gateway = createGateway();
  const scope = { type: MemoryStoreScopeType.USER, id: randomUUID() } as const;
  const path = 'notes/cognitive-runtime-prerequisite.md';
  const args = { path, body: `# Cognitive runtime validation\nThe deployment verification token is ${marker}.` };
  const abortSignal = AbortSignal.timeout(60_000);
  try {
    await gateway.validateWrite({ backend, scope, name: 'memory_write_page', args });
    await gateway.callTool({ backend, scope, access: ['write'], name: 'memory_write_page', args, abortSignal });
    await gateway.onModuleDestroy();
    gateway = createGateway();
    const read = await gateway.callTool({ backend, scope, access: ['read'], name: 'memory_read_page', args: { path }, abortSignal });
    const query = await gateway.callTool({
      backend,
      scope,
      access: ['read'],
      name: 'memory_query',
      args: { query: 'deployment verification token', limit: 3 },
      abortSignal,
    });
    const consumed = await consume?.(gateway, scope);
    return { runtimeVersion: installed.version, read: JSON.stringify(read), query: JSON.stringify(query), consumed };
  } finally {
    await gateway.onModuleDestroy();
    await rm(directory, { recursive: true, force: true });
  }
}
