import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { Repository } from 'typeorm';
import { CreateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/create-project.use-case';
import { UpdateProjectUseCase } from '@/server/lilka/projects/domain/use-cases/update-project.use-case';
import { ProjectsModule } from '@/server/lilka/projects/projects.module';
import { RecordingEntity } from '@/server/lilka/recordings/domain/entities/recording.entity';
import { QueryRecordingsUseCase } from '@/server/lilka/recordings/domain/use-cases/query-recordings.use-case';
import { RecordingsModule } from '@/server/lilka/recordings/recordings.module';
import { GlobalModule } from '@/server/shared/modules/global.module';

let workspace: string;
let ownedProjectId: string | undefined;
let app: NestFastifyApplication;
let baseUrl: string;
let createProject: CreateProjectUseCase;
let _updateProject: UpdateProjectUseCase;
let queryRecordings: QueryRecordingsUseCase;
let recordingRepository: Repository<RecordingEntity>;

beforeAll(async () => {
  workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lilka-recording-e2e-'));
  execFileSync('git', ['init', '-b', 'main', workspace], { stdio: 'ignore' });
  const entitiesPath = path.join(__dirname, '../../../src/**/*.entity{.ts,.js}');

  const moduleRef = await Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({
        type: 'sqlite',
        database: ':memory:',
        entities: [entitiesPath],
        synchronize: true,
        autoLoadEntities: true,
      }),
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
  _updateProject = app.get(UpdateProjectUseCase);
  queryRecordings = app.get(QueryRecordingsUseCase);
  recordingRepository = app.get<Repository<RecordingEntity>>(getRepositoryToken(RecordingEntity));
});

afterAll(async () => {
  await app?.close();
  if (ownedProjectId) await fs.rm(path.join(os.homedir(), '.lilka', 'recordings', ownedProjectId), { recursive: true, force: true });
  if (workspace) await fs.rm(workspace, { recursive: true, force: true });
});

describe('Recordings E2E', () => {
  it('should upload recording using binary stream and delete on TTL expiry', async () => {
    // 1. Create a project with TTL = 1 day
    const [project, error] = await createProject.execute({
      name: 'E2E Record Project',
      localFolderPath: workspace,
      recordingsTtlDays: 1,
    });
    if (error || !project) {
      throw error ?? new Error('Failed to create project');
    }
    ownedProjectId = project.id;
    expect(project.id).toBeDefined();
    expect(project.recordingsTtlDays).toBe(1);

    // 2. Upload recording using custom POST stream endpoint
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

    expect(response.status).toBe(201);
    const uploadedRecord = (await response.json()) as any;
    expect(uploadedRecord.id).toBeDefined();
    expect(uploadedRecord.name).toBe(name);
    expect(uploadedRecord.fileSize).toBeGreaterThan(0);

    // 3. Query the recordings list to verify it exists
    const list = await queryRecordings.execute(project.id);
    expect(list.length).toBe(1);
    expect(list[0].id).toBe(uploadedRecord.id);

    // 4. Download/GET recording via static API
    const getUrl = `${baseUrl}/api/recordings/${project.id}/${uploadedRecord.filename}`;
    const getResponse = await fetch(getUrl);
    expect(getResponse.status).toBe(200);
    const getBlob = await getResponse.blob();
    expect(getBlob.size).toBe(recordingBlob.size);

    // 5. Update TTL to an expired value and verify cleanup on next upload
    const dbRecord = await recordingRepository.findOneBy({ id: uploadedRecord.id });
    expect(dbRecord).not.toBeNull();
    if (!dbRecord) throw new Error('Db record not found');

    // Set createdAt to 2 days ago (expired since TTL is 1 day)
    dbRecord.createdAt = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await recordingRepository.save(dbRecord);

    // Create another recording (which triggers cleanup)
    const secondUploadUrl = `${baseUrl}/api/recordings/upload/${project.id}?name=NewerRecording&durationMs=2000`;
    const secondResponse = await fetch(secondUploadUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
      },
      body: new Blob([Buffer.from('newer-video-content')]),
    });
    expect(secondResponse.status).toBe(201);

    // After the second upload, the expired recording should have been cleaned up!
    const updatedList = await queryRecordings.execute(project.id);
    // The expired one is deleted, only the newer one remains
    expect(updatedList.length).toBe(1);
    expect(updatedList[0].id).not.toBe(uploadedRecord.id);

    // Verify physical file of the expired recording is deleted from home directory
    const expiredFilePath = path.join(os.homedir(), '.lilka', 'recordings', project.id, uploadedRecord.filename);
    const fileExists = await fs
      .stat(expiredFilePath)
      .then(() => true)
      .catch(() => false);
    expect(fileExists).toBe(false);

    // Cleanup: remove the remaining file too
    const remainingRecord = updatedList[0];
    const remainingFilePath = path.join(os.homedir(), '.lilka', 'recordings', project.id, remainingRecord.filename);
    await fs.unlink(remainingFilePath).catch(() => {});
  });
});
