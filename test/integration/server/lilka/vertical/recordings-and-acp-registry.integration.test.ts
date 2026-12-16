import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { DataSource } from 'typeorm';
import { FilesystemModule } from '@/server/lilka/filesystem/filesystem.module';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { RecordingEntity } from '@/server/lilka/recordings/domain/entities/recording.entity';
import { RecordingRepository } from '@/server/lilka/recordings/domain/repositories/recording.repository';
import { assertRecordingPath } from '@/server/lilka/recordings/domain/services/recording-storage';
import { QueryRecordingsUseCase } from '@/server/lilka/recordings/domain/use-cases/query-recordings.use-case';
import { RecordingsModule } from '@/server/lilka/recordings/recordings.module';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { createLilkaAppHarness, type LilkaAppHarness } from '../../../../harnesses/lilka-server.harness';
import { createTempWorkspace, overrideProcessEnv } from '../../../../harnesses/temp-workspace';

const ACP_STUB_SCRIPT = `
import readline from 'node:readline';
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {} }) + '\\n');
    return;
  }
  if (msg.method === 'session/new') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        sessionId: 'integration-stub-session',
        configOptions: [],
        modes: { currentModeId: 'default', availableModes: [{ id: 'default', name: 'Default' }] },
      },
    }) + '\\n');
    return;
  }
  if (msg.method === 'session/close') {
    rl.close();
    process.exit(0);
  }
  if (msg.method === 'session/prompt') {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: msg.params?.sessionId,
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ACP integration stub response' } },
      },
    }) + '\\n');
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } }) + '\\n');
  }
});
`;

describe('Recordings upload, storage, and TTL expiration', () => {
  let recordingWorkspace: ReturnType<typeof createTempWorkspace>;
  let restoreEnv: (() => void) | undefined;
  let app: NestFastifyApplication;
  let baseUrl: string;
  let createProject: CreateProjectUseCase;
  let queryRecordings: QueryRecordingsUseCase;
  let recordingRepository: RecordingRepository;
  let dataSource: DataSource;

  beforeAll(async () => {
    recordingWorkspace = createTempWorkspace('lilka-recording-integration-');
    const dataDir = recordingWorkspace.mkdir('data');
    const repoDir = recordingWorkspace.mkdir('repo');
    execFileSync('git', ['init', '-b', 'main', repoDir], { stdio: 'ignore' });
    restoreEnv = overrideProcessEnv({ LILKA_DATA_DIR: dataDir });

    const moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({ type: 'sqlite', database: ':memory:', synchronize: true, autoLoadEntities: true }),
        TRPCModule.forRoot({}),
        GlobalModule,
        LoggerModule.forRoot({ pinoHttp: { level: 'silent', autoLogging: false, quietReqLogger: true } }),
        FilesystemModule,
        ProjectsModule,
        RecordingsModule,
      ],
    }).compile();

    const fastifyAdapter = new FastifyAdapter({ logger: false });
    app = moduleRef.createNestApplication<NestFastifyApplication>(fastifyAdapter, { logger: false });
    await app.init();
    await app.listen(0, '127.0.0.1');

    const address = app.getHttpServer().address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}`;
    createProject = app.get(CreateProjectUseCase);
    queryRecordings = app.get(QueryRecordingsUseCase);
    recordingRepository = app.get(RecordingRepository);
    dataSource = app.get(DataSource);
  }, 30_000);

  afterAll(async () => {
    await app?.close();
    restoreEnv?.();
    recordingWorkspace?.cleanup();
  });

  it('uploads recordings via HTTP stream, persists exact bytes under LILKA_DATA_DIR, and deletes expired files on TTL cleanup', async () => {
    const [project, error] = await createProject.execute({
      name: 'Recordings Integration Project',
      localFolderPath: recordingWorkspace.path('repo'),
      recordingsTtlDays: 1,
    });
    if (error || !project) throw error ?? new Error('Failed to create project');
    expect(project.recordingsTtlDays).toBe(1);

    const payloadBytes = Buffer.from('fake-webm-video-data-content');
    const name = 'Streamed Recording';
    const durationMs = 4000;
    const sources = JSON.stringify([{ type: 'display', label: 'Screen' }]);

    const uploadUrl = `${baseUrl}/api/recordings/upload/${project.id}?name=${encodeURIComponent(name)}&durationMs=${durationMs}&sources=${encodeURIComponent(sources)}`;
    const response = await fetch(uploadUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: payloadBytes,
    });
    expect(response.status).toBe(201);
    const uploadedRecord = (await response.json()) as any;
    expect(uploadedRecord.id).toBeDefined();
    expect(uploadedRecord.name).toBe(name);
    expect(uploadedRecord.fileSize).toBe(payloadBytes.length);

    const storedPath = await assertRecordingPath(project.id, uploadedRecord.filename);
    const diskBytes = await fs.readFile(storedPath);
    expect(diskBytes.equals(payloadBytes)).toBe(true);

    const list = await queryRecordings.execute(project.id);
    expect(list.length).toBe(1);
    expect(list[0].id).toBe(uploadedRecord.id);

    // Backdate createdAt beyond the 1-day TTL in SQLite
    const expiredDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await dataSource.getRepository(RecordingEntity).update(uploadedRecord.id, { createdAt: expiredDate });
    const expiredRecord = await recordingRepository.findById(uploadedRecord.id);
    expect(expiredRecord).not.toBeNull();

    // Uploading a newer recording triggers TTL cleanup for expired recordings
    const secondResponse = await fetch(`${baseUrl}/api/recordings/upload/${project.id}?name=NewerRecording&durationMs=2000`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: Buffer.from('newer-video-content'),
    });
    expect(secondResponse.status).toBe(201);

    const updatedList = await queryRecordings.execute(project.id);
    expect(updatedList.length).toBe(1);
    expect(updatedList[0].id).not.toBe(uploadedRecord.id);

    const expiredFileExists = await fs
      .stat(storedPath)
      .then(() => true)
      .catch(() => false);
    expect(expiredFileExists).toBe(false);

    // Regression: ChatAttachmentController and RecordingFileServer share Fastify's
    // application/octet-stream stream parser in the same app without clobbering each other.
    const attachmentBytes = Buffer.from('chat-attachment-binary-payload');
    const attachmentResponse = await fetch(`${baseUrl}/api/chat-attachments?name=sample.bin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: attachmentBytes,
    });
    expect(attachmentResponse.status).toBe(201);
    const attachmentBody = (await attachmentResponse.json()) as { path: string };
    expect(attachmentBody.path).toContain('chat-attachments');
    const storedAttachment = await fs.readFile(attachmentBody.path);
    expect(storedAttachment.equals(attachmentBytes)).toBe(true);
  });
});

describe('Recordings tRPC CRUD and ACP registry over real AppModule', () => {
  let harness: LilkaAppHarness<true, false>;
  let stubAgentPath: string;

  beforeAll(async () => {
    harness = await createLilkaAppHarness({
      skipSeeds: true,
      prefix: 'lilka-acp-registry',
    });
    stubAgentPath = harness.workspace.writeFile('fixtures/acp-stub-agent.mjs', ACP_STUB_SCRIPT);
  }, 60_000);

  afterAll(async () => {
    await harness?.close();
  });

  it('creates, lists, and deletes a recording via recordingRouter over tRPC', async () => {
    const trpc = harness.trpcClient;
    const project = await harness.seedProject({ name: 'Recording tRPC Project' });
    const created = await trpc.recordingRouter.createRecording.mutate({
      projectId: project.id,
      name: 'Base64 Recording',
      durationMs: 2500,
      data: Buffer.from('trpc-recording-bytes').toString('base64'),
      sources: [{ type: 'display', label: 'Primary Display' }],
    });
    expect(created.id).toBeDefined();
    expect(created.name).toBe('Base64 Recording');

    const listed = await trpc.recordingRouter.listByProject.query({ projectId: project.id });
    expect(listed.some((item) => item.id === created.id)).toBe(true);

    await trpc.recordingRouter.deleteRecording.mutate({ id: created.id, projectId: project.id });
    const afterDelete = await trpc.recordingRouter.listByProject.query({ projectId: project.id });
    expect(afterDelete).toHaveLength(0);
  });

  it('returns a non-empty ACP registry catalog including kiro-cli and tests a manual stub ACP provider over tRPC', async () => {
    const trpc = harness.trpcClient;
    const registry = await trpc.acpRouter.queryAcpRegistry.query();
    expect(registry.version).toBeTruthy();
    expect(Array.isArray(registry.agents)).toBe(true);
    expect(registry.agents.length).toBeGreaterThan(0);

    const kiro = registry.agents.find((agent) => agent.id === 'kiro-cli');
    expect(kiro).toBeDefined();
    expect(kiro?.name).toBe('Kiro');
    expect(kiro?.featured).toBe(false);
    expect(kiro?.distributionType).toBe('path');

    const provider = await trpc.acpRouter.createAcpProvider.mutate({
      name: 'Integration Stub ACP',
      command: process.execPath,
      args: [stubAgentPath],
    });
    expect(provider.id).toBeDefined();
    expect(provider.command).toBe(process.execPath);
    expect(provider.args).toEqual([stubAgentPath]);

    const testResult = await trpc.acpRouter.testAcpProvider.mutate({ id: provider.id });
    expect(testResult.ok).toBe(true);
    expect(testResult.provider.lastTestStatus).toBe('ok');
    expect(testResult.provider.lastTestError).toBeNull();
    expect(testResult.modes?.currentModeId).toBe('default');
  });
});
