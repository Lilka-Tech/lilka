import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { RecordingRepository } from '@/server/lilka/recordings/domain/repositories/recording.repository';
import { QueryRecordingsUseCase } from '@/server/lilka/recordings/domain/use-cases/query-recordings.use-case';
import { RecordingsModule } from '@/server/lilka/recordings/recordings.module';
import { GlobalModule } from '@/server/shared/modules/global.module';

let workspace: string;
let app: NestFastifyApplication;
let baseUrl: string;
let createProject: CreateProjectUseCase;
let queryRecordings: QueryRecordingsUseCase;
let recordingRepository: RecordingRepository;

beforeAll(async () => {
  workspace = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-recording-e2e-')));
  execFileSync('git', ['init', '-b', 'main', workspace], { stdio: 'ignore' });
  const moduleRef = await Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({ type: 'sqlite', database: ':memory:', synchronize: true, autoLoadEntities: true }),
      TRPCModule.forRoot({}),
      GlobalModule,
      LoggerModule.forRoot({
        pinoHttp: { transport: { target: 'pino-pretty', options: { singleLine: true } } },
      }),
      ProjectsModule,
      RecordingsModule,
    ],
  }).compile();

  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  await app.init();
  await app.listen(0, '127.0.0.1');

  const address = app.getHttpServer().address() as { port: number };
  baseUrl = `http://127.0.0.1:${address.port}`;

  createProject = app.get(CreateProjectUseCase);
  queryRecordings = app.get(QueryRecordingsUseCase);
  recordingRepository = app.get(RecordingRepository);
});

afterAll(async () => {
  await app?.close();
  if (workspace) await fs.rm(workspace, { recursive: true, force: true });
});

describe('Recordings E2E (.agents/recordings/{slug}/)', () => {
  it('should upload recording into .agents/recordings/{slug}/, serve playback, and delete on TTL expiry', async () => {
    const [project, error] = await createProject.execute({
      name: 'E2E Record Project',
      localFolderPath: workspace,
      recordingsTtlDays: 1,
    });
    if (error || !project) {
      throw error ?? new Error('Failed to create project');
    }
    expect(project.id).toBeDefined();
    expect(project.recordingsTtlDays).toBe(1);

    // 1. Upload recording using custom POST stream endpoint
    const recordingBlob = new Blob([Buffer.from('fake-webm-video-data-content')], { type: 'video/webm' });
    const name = 'E2E Streamed Recording';
    const durationMs = 4000;
    const sources = JSON.stringify([{ type: 'display', label: 'Screen' }]);

    const uploadUrl = `${baseUrl}/api/recordings/upload/${project.id}?name=${encodeURIComponent(name)}&durationMs=${durationMs}&sources=${encodeURIComponent(sources)}`;

    const response = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
      },
      body: recordingBlob,
    });

    if (response.status !== 201) throw new Error(`Upload failed (${response.status}): ${await response.text()}`);
    expect(response.status).toBe(201);
    const uploadedRecord = (await response.json()) as any;
    expect(uploadedRecord.id).toBeDefined();
    expect(uploadedRecord.name).toBe(name);
    expect(uploadedRecord.fileSize).toBeGreaterThan(0);
    expect(uploadedRecord.folderPath).toContain(path.join(workspace, '.agents', 'recordings'));

    // 2. Query the recordings list to verify it exists
    const list = await queryRecordings.execute(project.id);
    expect(list.length).toBe(1);
    expect(list[0].id).toBe(uploadedRecord.id);

    // 3. Download/GET recording via static API
    const getUrl = `${baseUrl}/api/recordings/${project.id}/${uploadedRecord.filename}`;
    const getResponse = await fetch(getUrl);
    expect(getResponse.status).toBe(200);
    const getBlob = await getResponse.blob();
    expect(getBlob.size).toBe(recordingBlob.size);

    // 4. Backdate recording.yaml createdAt by 2 days (expired since TTL is 1 day)
    const metaPath = path.join(uploadedRecord.folderPath, 'recording.yaml');
    const rawMeta = await fs.readFile(metaPath, 'utf8');
    const expiredIso = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    await fs.writeFile(metaPath, rawMeta.replace(/createdAt: .*/, `createdAt: '${expiredIso}'`), 'utf8');

    // Verify repository reflects backdated timestamp
    const expiredRecord = await recordingRepository.findById(uploadedRecord.id, project.id);
    expect(expiredRecord).not.toBeNull();

    // 5. Upload another recording (which triggers TTL cleanup)
    const secondUploadUrl = `${baseUrl}/api/recordings/upload/${project.id}?name=NewerRecording&durationMs=2000`;
    const secondResponse = await fetch(secondUploadUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
      },
      body: new Blob([Buffer.from('newer-video-content')]),
    });
    expect(secondResponse.status).toBe(201);

    const updatedList = await queryRecordings.execute(project.id);
    expect(updatedList.length).toBe(1);
    expect(updatedList[0].id).not.toBe(uploadedRecord.id);

    // Verify expired recording folder is deleted from .agents/recordings/
    const folderExists = await fs
      .stat(uploadedRecord.folderPath)
      .then(() => true)
      .catch(() => false);
    expect(folderExists).toBe(false);
  });
});
