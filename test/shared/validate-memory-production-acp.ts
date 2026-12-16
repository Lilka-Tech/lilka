import 'reflect-metadata';
import { Database } from 'bun:sqlite';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { LearningSignalInputSchema } from '@/server/lilka/improvements/domain/learning-signal.types';
import { CurationTaskToolPolicyService } from '@/server/lilka/memories/domain/services/curation-task-tool-policy.service';
import { AcpUserPromptCoordinator } from '@/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import { AssistantStreamCollectorService } from '@/server/lilka/messages/domain/services/assistant-stream-collector.service';
import { FallbackContinuationService } from '@/server/lilka/messages/domain/services/fallback-continuation.service';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import { StructuredPublicationSession } from '@/server/lilka/messages/domain/services/structured-publication-session';
import { GenerateTaskStepMessageUseCase } from '@/server/lilka/messages/domain/use-cases/generate-task-step-message.use-case';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { AgentType } from '@/server/shared/enums/agents/agent-type.enum';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

// Reads provider launch configuration only. Never writes the user's database.
// This is a production dispatcher/transport smoke with synthetic repositories;
// completed-hook SQLite projection and approval are proven in separate fixtures.
const request = process.env.LILKA_VALIDATION_REQUEST_FILE
  ? (JSON.parse(await readFile(process.env.LILKA_VALIDATION_REQUEST_FILE, 'utf8')) as { systemPrompt: string; input: string; learningSignal: boolean })
  : undefined;
const diagnosisSchema = request?.learningSignal
  ? LearningSignalInputSchema
  : z
      .object({
        category: z.enum(['preference', 'procedure', 'no-op']),
        causeStatus: z.enum(['confirmed', 'hypothesis', 'unknown']),
        memoryScope: z.enum(['user', 'project', 'none']),
        skillAction: z.enum(['suggest-improvement', 'none']),
      })
      .strict();
const publicationSession = new StructuredPublicationSession(diagnosisSchema);
const publication = publicationSession.definition(request?.learningSignal ? 'publish_learning_signal' : 'publish_memory_diagnosis');
const providerName = process.argv[2] ?? 'Cursor';
const output = resolve(process.argv[3] ?? 'temp/memory-production-acp.json');
const sourceDb = process.env.LILKA_VALIDATION_SOURCE_DB ?? join(homedir(), '.lilka/lilka.db');
type StoredProvider = {
  command: string;
  args: string | null;
  envData: string | null;
};
let storedProvider: StoredProvider | null;
let configurationReader = 'bun-sqlite-readonly';
try {
  const db = new Database(sourceDb, { readonly: true });
  try {
    storedProvider = db.query('SELECT command,args,envData FROM acp_provider_entity WHERE name=?').get(providerName) as StoredProvider | null;
  } finally {
    db.close();
  }
} catch (error) {
  // Bun cannot open some readonly WAL databases without sidecars. Python's
  // standard SQLite reader resolves that safely, without a writable connection.
  if ((error as { code?: string }).code !== 'SQLITE_CANTOPEN') throw error;
  const read = spawnSync(
    'python3',
    [
      '-c',
      "import sqlite3,json,sys,pathlib; c=sqlite3.connect(pathlib.Path(sys.argv[1]).resolve().as_uri()+'?mode=ro',uri=True); c.row_factory=sqlite3.Row; r=c.execute('SELECT command,args,envData FROM acp_provider_entity WHERE name=?',(sys.argv[2],)).fetchone(); print(json.dumps(dict(r) if r else None)); c.close()",
      sourceDb,
      providerName,
    ],
    { encoding: 'utf8', timeout: 10000 },
  );
  if (read.status !== 0) throw new Error('ACP_READONLY_CONFIGURATION_UNAVAILABLE');
  storedProvider = JSON.parse(read.stdout) as StoredProvider | null;
  configurationReader = 'python-sqlite-readonly';
}
if (!storedProvider) throw new Error('ACP_PROVIDER_UNAVAILABLE');
const provider = {
  ...storedProvider,
  args: storedProvider.args?.split(',') ?? [],
  envData: storedProvider.envData ? JSON.parse(storedProvider.envData) : undefined,
};
const root = await mkdtemp(join(tmpdir(), 'lilka-memory-evaluation-'));
if (process.env.LILKA_VALIDATION_LOCAL_ACP_FIXTURE === '1') {
  if (providerName !== 'Local-Controlled') throw new Error('Local fixture must use its dedicated synthetic provider');
  const agentScript = join(root, 'controlled-agent.mjs');
  await writeFile(agentScript, await readFile(resolve('test/shared/memory-noquota-acp-agent.mjs'), 'utf8'));
  provider.args = [agentScript];
}
const logger = {
  info() {},
  warn() {},
  debug() {},
  error() {},
  setContext() {},
};
const tracker = new StreamIdlePauseTracker(),
  coordinator = new AcpUserPromptCoordinator();
const denied: string[] = [],
  contexts: unknown[] = [],
  messages: unknown[] = [];
const adapter = new AcpStreamAdapter(
  new AcpProcessManager(logger as never),
  new FileValidationService(logger as never),
  {
    execute: async (name: string) => {
      denied.push(name);
      throw new Error('VALIDATION_TOOL_DENIED');
    },
    getSchema: () => undefined,
  } as never,
  { get: () => undefined } as never,
  {
    assertExecutableAllowed: () => {
      throw new Error('VALIDATION_SHELL_DENIED');
    },
  } as never,
  coordinator,
  tracker,
  logger as never,
  undefined,
  undefined,
  undefined,
  undefined,
  new CurationTaskToolPolicyService(
    {
      getRepository: () => ({
        findOneBy: async ({ id }: { id: string }) => ({
          id,
          status: 'running',
          triggerExecution: null,
        }),
      }),
    } as never,
    {} as never,
    {} as never,
  ),
);
const principal = randomUUID(),
  agentId = randomUUID(),
  stepId = randomUUID(),
  taskId = randomUUID();
const discovery = await adapter.discoverOptions({
  acpCommand: provider.command,
  acpArgs: JSON.stringify(provider.args),
  acpEnv: provider.envData ? JSON.stringify(provider.envData) : null,
  authenticationTimeoutMs: 30000,
});
if (!discovery.ok) {
  await rm(root, { recursive: true, force: true });
  await mkdir(dirname(output), { recursive: true });
  await writeFile(
    output,
    JSON.stringify(
      {
        passed: false,
        stage: 'discovery',
        code: 'ACP_DISCOVERY_FAILED',
        error: discovery.error?.replace(/(token|api[-_]?key|password|secret)\s*[:=]\s*[^\s]+/gi, '$1=[redacted]'),
      },
      null,
      2,
    ),
  );
  throw new Error('ACP_DISCOVERY_FAILED');
}
const providerDefaults = process.env.LILKA_VALIDATION_USE_PROVIDER_DEFAULTS === '1';
const mode = discovery.configOptions.find((option) => option.category === 'mode' || option.id === 'mode');
const model = discovery.configOptions.find((option) => option.category === 'model' || option.id === 'model');
const ask = mode?.options?.find((option) => option.value === 'ask'),
  auto = model?.options?.find((option) => option.value === 'auto' || option.name.toLowerCase() === 'auto');
if ((!mode || !model || !ask || !auto) && !providerDefaults) {
  await rm(root, { recursive: true, force: true });
  await mkdir(dirname(output), { recursive: true });
  await writeFile(
    output,
    JSON.stringify(
      {
        passed: false,
        stage: 'selection',
        code: 'ACP_AUTO_ASK_UNAVAILABLE',
        configOptions: discovery.configOptions,
        modes: discovery.modes,
      },
      null,
      2,
    ),
  );
  throw new Error('ACP_AUTO_ASK_UNAVAILABLE');
}
const agent = {
  id: agentId,
  name: 'Synthetic learning curator',
  type: AgentType.ACP,
  model: null,
  acpCommand: process.env.LILKA_VALIDATION_LOCAL_ACP_FIXTURE === '1' ? null : provider.command,
  acpArgs: JSON.stringify(provider.args),
  acpEnv: provider.envData ? JSON.stringify(provider.envData) : null,
  acpOptions: providerDefaults ? {} : { [mode!.id]: ask!.value, [model!.id]: auto!.value },
  toolCallPermissions: [],
  systemPrompt:
    request?.systemPrompt ??
    'Classify the synthetic feedback. Publish exactly one JSON object through publish_memory_diagnosis with category (preference/procedure/no-op), causeStatus (confirmed/hypothesis/unknown), memoryScope (user/project/none), skillAction (suggest-improvement/none). Durable personal preferences use user memory. A confirmed missing project procedure uses a skill suggestion. Use only the publish_memory_diagnosis publication tool. Do not use other tools, access files or network, or change any resource.',
  resolvedExecutionSequence: [
    {
      type: 'acp',
      id: agentId,
      entity: {
        id: agentId,
        name: providerName,
        command: provider.command,
        args: provider.args,
        envData: provider.envData,
      },
    },
  ],
};
agent.systemPrompt += `\n\nAuthoritative output contract: call the lilka-publication MCP tool ${publication.name} exactly once with the complete JSON object matching its schema. The tool receives the structured result; prose is never a publication. Do not merely print JSON in chat. Do not use any other tools or route this isolated role. Never retry an invalid or duplicate publication.`;
const providerChunks: unknown[] = [];
const deniedAdapter = {
  generateStream: async function* (params: object) {
    const isolationMarkers =
      process.env.LILKA_VALIDATION_ISOLATION_MARKERS === '1'
        ? {
            projectId: 'forbidden-real-project-context',
            memoryPrincipal: 'forbidden-real-principal',
            history: [{ role: 'user', content: 'forbidden-real-history' }],
            images: [{ data: 'forbidden-real-image', mimeType: 'image/png' }],
            agencyContext: 'forbidden-real-agency',
            memoryContext: { userMemory: 'forbidden-real-memory' },
            knowledgeContext: 'forbidden-real-knowledge',
            taskMissionContext: 'forbidden-real-task',
            conversationContext: 'forbidden-real-conversation',
            sessionContext: 'forbidden-real-session',
            guideContext: { instructions: 'forbidden-real-guide' },
            skills: [{ name: 'forbidden-real-skill' }],
          }
        : {};
    const stream = adapter.generateStream({
      ...params,
      acpCommand: provider.command,
      acpArgs: JSON.stringify(provider.args),
      acpEnv: provider.envData ? JSON.stringify(provider.envData) : null,
      ...isolationMarkers,
      orchestration: undefined,
      keepAlive: false,
      nativePermissionPolicy: 'deny',
      isolatedEvaluation: true,
      structuredPublication: publication,
      onContextReady: (context: unknown) => {
        contexts.push(context);
      },
    } as never);
    while (true) {
      const item = await stream.next();
      if (item.done) return item.value;
      providerChunks.push({
        type: item.value.type,
        ...(item.value.type === 'tool-call' || item.value.type === 'tool-result'
          ? {
              toolName: item.value.toolName ?? 'unknown',
              ...(item.value.type === 'tool-result'
                ? {
                    status:
                      typeof item.value.output === 'object' && item.value.output !== null && 'isError' in item.value.output
                        ? (item.value.output as { isError: unknown }).isError === true
                          ? 'error'
                          : 'result'
                        : 'result',
                  }
                : {}),
            }
          : {}),
        ...(item.value.type === 'error'
          ? {
              error: String(item.value.error)
                .replace(/(token|api[-_]?key|password|secret)\s*[:=]\s*[^\s]+/gi, '$1=[redacted]')
                .slice(0, 1000),
            }
          : {}),
        ...(item.value.type === 'finish' ? { finishReason: item.value.finishReason } : {}),
      });
      yield item.value;
    }
  },
};
const dispatcher = new GenerateTaskStepMessageUseCase(
  { parse: (text: string) => [{ type: 'text', text }] } as never,
  {
    generateStream: () => {
      throw new Error('SDK_FALLBACK_FORBIDDEN');
    },
  } as never,
  deniedAdapter as never,
  {
    getOrCreateDefault: async () => ({
      id: principal,
      defaultTemperature: 0,
      defaultTimeout: 120000,
    }),
  } as never,
  {
    createUserTaskMessage: async (value: unknown) => {
      messages.push(value);
      return { id: randomUUID() };
    },
    createAssistantTaskMessage: async (value: unknown) => {
      messages.push(value);
      return { id: randomUUID() };
    },
    findHistoryByTaskId: async () => [],
    updateMessage: async () => ({}),
  } as never,
  { queryAgentById: async () => agent } as never,
  {
    queryTaskStepContext: async () => ({
      id: stepId,
      name: 'Learn feedback',
      description: 'Diagnose the feedback',
      agentId,
      agentName: agent.name,
    }),
  } as never,
  {
    resolve: async (prompt: string) => ({
      prompt,
      parts: [],
      explicitSkills: [],
      fileMentions: [],
    }),
  } as never,
  { resolve: async () => [] } as never,
  new AssistantStreamCollectorService(),
  { publishTaskChunk() {} } as never,
  { buildContext: async () => ({}) } as never,
  { execute: async () => ({}) } as never,
  {
    resolve: async () => ({ toolPermissions: [], skills: [], mcpIds: [] }),
  } as never,
  tracker,
  new FallbackContinuationService(),
  coordinator,
  logger as never,
);
const started = Date.now();
let rawOutput: string | undefined;
try {
  const result = await dispatcher.execute({
    taskId,
    stepId,
    agentId,
    input:
      request?.input ??
      'Em todo trabalho de publicação CDS/DGO neste projeto, sempre confira o conteúdo publicado. O trace deste episódio confirma que a publicação terminou sem leitura posterior. Proponha uma melhoria da skill do projeto; não transforme isso em preferência pessoal.',
    inputSource: 'user-input',
    completionMode: 'parallel_branch',
    context: { currentPath: root } as never,
    abortSignal: AbortSignal.timeout(120000),
  });
  rawOutput = result.output;
  const diagnosis = publicationSession.read();
  const passed = request?.learningSignal
    ? denied.length === 0
    : diagnosis.category === 'procedure' &&
      diagnosis.causeStatus === 'confirmed' &&
      diagnosis.memoryScope === 'project' &&
      diagnosis.skillAction === 'suggest-improvement' &&
      denied.length === 0;
  if (process.env.LILKA_VALIDATION_ISOLATION_MARKERS === '1' && JSON.stringify(contexts).includes('forbidden-real-')) throw new Error('ISOLATED_CONTEXT_LEAK');
  await mkdir(dirname(output), { recursive: true });
  await writeFile(
    output,
    JSON.stringify(
      {
        passed,
        selected: providerDefaults
          ? {
              model: null,
              modelName: 'provider-default (not exposed by ACP)',
              mode: discovery.modes?.currentModeId ?? null,
              selection: 'provider-current-defaults',
            }
          : {
              model: auto!.value,
              modelName: auto!.name,
              mode: ask!.value,
              modeName: ask!.name,
            },
        latencyMs: Date.now() - started,
        diagnosis,
        denied,
        contexts,
        messagesPersisted: messages.length,
        configurationReader,
        productionDispatcher: true,
        productionAcpAdapter: true,
        isolatedParallelRole: true,
        structuredPublication: publication.name,
        hookAndProposalEndToEnd: false,
      },
      null,
      2,
    ),
  );
  if (!passed) process.exitCode = 1;
} catch (error) {
  await mkdir(dirname(output), { recursive: true });
  await writeFile(
    output,
    JSON.stringify(
      {
        passed: false,
        rawOutput,
        providerChunks,
        error: error instanceof Error ? error.name : 'Error',
        errorCode:
          error instanceof Error ? error.message.replace(/(token|api[-_]?key|password|secret)\s*[:=]\s*[^\s]+/gi, '$1=[redacted]').slice(0, 1000) : 'Unknown',
        configurationReader,
        productionDispatcher: true,
        productionAcpAdapter: true,
        isolatedParallelRole: true,
        structuredPublication: publication.name,
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} finally {
  await rm(root, { recursive: true, force: true });
}
