/** Isolated UI fixture: never reads production memory or user files. */
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { createServer } from 'vite';
import { isolateServerRuntime } from '../e2e/lilka/isolated-server-runtime';

const runtime = isolateServerRuntime();
const persistentStorage = process.env.LILKA_MEMORY_UI_STORAGE_DIR;
if (persistentStorage) {
  if (dirname(resolve(persistentStorage)) !== '/tmp' || !resolve(persistentStorage).startsWith('/tmp/lilka-memory-noquota-'))
    throw new Error('Persistent fixture must use an immediate /tmp/lilka-memory-noquota-* directory');
  try {
    if (lstatSync(persistentStorage).isSymbolicLink()) throw new Error('Persistent fixture refuses a symbolic root');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  mkdirSync(persistentStorage, { recursive: true });
  const actualRoot = realpathSync(persistentStorage);
  if (!actualRoot.startsWith(`${realpathSync('/tmp')}/lilka-memory-noquota-`)) throw new Error('Persistent fixture root escaped temporary storage');
  const rejectLinks = (path: string): void => {
    const entry = lstatSync(path);
    if (entry.isSymbolicLink()) throw new Error('Persistent fixture refuses symbolic links');
    if (entry.isDirectory()) for (const name of readdirSync(path)) rejectLinks(join(path, name));
  };
  rejectLinks(persistentStorage);
  process.env.LILKA_DATA_DIR = persistentStorage;
  process.env.LILKA_MEMORY_USER_ROOT = join(persistentStorage, 'memory', 'users');
  process.env.LILKA_MEMORY_PROJECT_ROOT = join(persistentStorage, 'memory', 'projects');
}
const { createChatE2EServer } = await import('../e2e/lilka/chat/setup');
const { LearningSignalService } = await import('@/server/lilka/improvements/domain/services/learning-signal.service');
const { GetOrCreateDefaultUserSettingsUseCase } = await import('@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case');
const { ProjectEntity } = await import('@/server/lilka/projects/domain/entities/project.entity');
const { CreateImprovementProposalUseCase } = await import('@/server/lilka/improvements/domain/use-cases/create-improvement-proposal.use-case');
const { ContextCompressorAgentSeed } = await import('@/server/lilka/agents/outbound/seed/context-compressor-agent.seed');
const { ImprovementTargetType } = await import('@/server/shared/enums/improvements/improvement-target-type.enum');
const { app, baseUrl } = await createChatE2EServer({ ...(persistentStorage ? { databasePath: join(persistentStorage, 'lilka.sqlite') } : {}) });
await app.get(ContextCompressorAgentSeed).runBootstrap();
const db = app.get(DataSource);
const settings = await app.get(GetOrCreateDefaultUserSettingsUseCase).execute();
// Browser fixture has no cloud session: pin the offline principal explicitly.
await db.getRepository('UserSettingsEntity').update(settings.id, { activeAccountId: null });
const principal = settings.id;
await app.get(LearningSignalService).initialize();
const existingSignal = (await db.query('SELECT id FROM learning_signals WHERE batch_id = ? AND fingerprint = ?', ['ui-fixture', 'ui-fixture']))[0];
const id = existingSignal?.id ?? randomUUID();
const signal = {
  id,
  version: 1,
  batchId: 'ui-fixture',
  runId: 'ui-fixture',
  principalId: principal,
  scope: { type: 'user', id: principal },
  episodeKey: 'ui-fixture',
  engineRevision: 1,
  sourceHashes: {},
  fingerprint: 'ui-fixture',
  input: {
    version: 1,
    category: 'procedure',
    problem: 'Synthetic feedback: publication was not checked.',
    cause: { status: 'confirmed', explanation: 'The fixture trace shows the missing readback.' },
    sourceIds: [randomUUID()],
    routes: [
      {
        targetType: 'skill',
        targetId: null,
        title: 'Add publication verification',
        reason: 'Readback is missing.',
        proposedChange: {},
        validationPlan: 'Check the local fixture.',
        dependsOn: [],
      },
    ],
  },
  state: 'awaiting-resolution',
  attempts: 0,
  proposalIds: [],
  errorCode: null,
  createdAt: new Date().toISOString(),
};
await db.query('INSERT OR IGNORE INTO learning_signals VALUES (?,?,?,?)', [id, signal.batchId, signal.fingerprint, JSON.stringify(signal)]);
let project = await db
  .getRepository(ProjectEntity)
  .findOneOrFail({ where: { name: 'Default Project' } })
  .catch(() => db.getRepository(ProjectEntity).findOneOrFail({ where: {} }));
if (persistentStorage) {
  const folder = join(persistentStorage, 'project');
  mkdirSync(folder, { recursive: true });
  project =
    (await db.getRepository(ProjectEntity).findOneBy({ name: 'Memory Electron fixture' })) ??
    (await db.getRepository(ProjectEntity).save({ name: 'Memory Electron fixture', localFolderPath: folder, harnessSharingEnabled: true }));
}
const proposal =
  (await db.getRepository('ImprovementProposalEntity').findOneBy({ projectId: project.id, title: 'Synthetic skill package', source: 'human' })) ??
  (await app.get(CreateImprovementProposalUseCase).execute({
    targetType: ImprovementTargetType.SKILL,
    targetId: null,
    targetName: 'UI fixture skill',
    projectId: project.id,
    title: 'Synthetic skill package',
    rationale: 'Verify a local package without running it during apply.',
    source: 'human',
    validationPlan: 'Isolated subprocess stdout and readback.',
    riskAssessment: 'Only synthetic local files.',
    metadata: null,
    proposedChange: {
      learningPackage: true,
      name: 'UI fixture skill',
      description: 'Local CDS fixture',
      files: [
        {
          path: 'SKILL.md',
          content:
            '---\nname: local-cds-fixture\ndescription: Verify a synthetic CDS publication\n---\n\n# Local CDS\nUse verify in scripts/verify.sh to read back the publication before declaring success.',
        },
        {
          path: 'manifest.json',
          content: JSON.stringify({
            learning: { version: 1, enabled: true, domain: 'CDS/DGO', triggers: ['publish CDS'], excludes: [], priority: 0 },
            scripts: [
              {
                name: 'verify',
                description: 'Read the fixture',
                entrypoint: 'scripts/verify.sh',
                arguments: [],
                outputs: ['result.txt'],
                effects: ['read-local', 'write-local'],
                dependencies: [],
                smoke: {
                  args: [],
                  inputFiles: [{ path: 'input.txt', content: 'published' }],
                  expectedStdout: 'published',
                  expectedFiles: [{ path: 'result.txt', content: 'published' }],
                },
              },
            ],
          }),
        },
        { path: 'scripts/verify.sh', content: 'cat input.txt > result.txt; cat result.txt' },
      ],
    },
  }));
if (process.env.LILKA_MEMORY_UI_ACCOUNT_FIXTURE === 'true') {
  process.env.VITE_GOOGLE_CLIENT_ID = 'synthetic-fixture-only';
  process.env.VITE_API_URL = '/__fixture-api/trpc';
}
const vite = await createServer({
  root: resolve('src/client/lilka'),
  configFile: false,
  cacheDir: runtime.cacheDir,
  plugins: [
    (await import('@vitejs/plugin-react')).default(),
    {
      name: 'owned-memory-ui-regression-fixture',
      configureServer(server: import('vite').ViteDevServer) {
        server.middlewares.use('/__memory-ui-fixture', (_request, response) => {
          response.setHeader('Content-Type', 'application/json');
          response.end(JSON.stringify({ fixture: 'memory-learning-ui', projectId: project.id, isolated: true }));
        });
      },
    },
    ...(process.env.LILKA_MEMORY_UI_ACCOUNT_FIXTURE === 'true'
      ? [
          {
            name: 'synthetic-memory-account-fixture',
            configureServer(server: import('vite').ViteDevServer) {
              server.middlewares.use('/__memory-fixture', (_request, response) => {
                response.setHeader('Content-Type', 'application/json');
                response.end(JSON.stringify({ fixture: 'memory-noquota-electron', projectId: project.id, persistent: Boolean(persistentStorage) }));
              });
              server.middlewares.use('/__fixture-api/trpc', (request, response) => {
                const token = request.headers.authorization?.replace(/^Bearer /, '');
                let principal = 'fixture-account-a';
                try {
                  principal = JSON.parse(Buffer.from(token?.split('.')[1] ?? '', 'base64').toString()).sub ?? principal;
                } catch {}
                const method = request.url?.split('?')[0]?.replace(/^\//, '');
                const data =
                  method === 'userRouter.getMyProfile'
                    ? { id: principal, displayName: principal }
                    : method?.includes('Preferences')
                      ? {
                          revision: 1,
                          defaultTemperature: 0.7,
                          defaultTopP: null,
                          defaultPresencePenalty: null,
                          defaultFrequencyPenalty: null,
                          defaultTimeout: 30000,
                          preferences: null,
                        }
                      : null;
                response.setHeader('Content-Type', 'application/json');
                response.end(JSON.stringify({ result: { data } }));
              });
            },
          },
        ]
      : []),
  ],
  resolve: {
    alias: {
      '@': resolve('src'),
      '@brand': resolve('src/assets/brand'),
      '@client': resolve('src/client'),
      '@server': resolve('src/server'),
      '@shared': resolve('src/server/shared'),
    },
  },
  server: { port: Number(process.env.LILKA_MEMORY_UI_PORT ?? 5134), strictPort: true, proxy: { '/trpc': { target: baseUrl, changeOrigin: true } } },
  optimizeDeps: { exclude: ['monaco-editor'] },
});
await vite.listen();
console.log(
  JSON.stringify({
    fixtureUrl: `http://localhost:${process.env.LILKA_MEMORY_UI_PORT ?? 5134}`,
    projectId: project.id,
    proposalId: proposal.id,
    signalId: id,
    principal,
    apiBase: baseUrl,
  }),
);
