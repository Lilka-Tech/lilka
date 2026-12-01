import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { createServer } from 'vite';
import { isolateServerRuntime } from '../e2e/lilka/isolated-server-runtime';

const runtime = isolateServerRuntime();
const directory = process.env.PHASE4_RECEIPTS_FIXTURE_DIR ?? '/tmp/lilka-phase4-receipts-ui';
await mkdir(directory, { recursive: true });
const { createAgencyE2EServer } = await import('../e2e/lilka/agency/setup');
const { UserSettingsContract } = await import('@/server/lilka/messages/domain/contracts/user-settings.contract');
const { app, baseUrl } = await createAgencyE2EServer({
  databasePath: path.join(directory, 'fixture.sqlite'),
});
const db = app.get(DataSource);
const settings = await app.get(UserSettingsContract).getOrCreateDefault();
const project = await db.getRepository('ProjectEntity').save({
  name: 'ACP reconciliation QA',
  localFolderPath: directory,
  ownerId: settings.activeAccountId ?? settings.id,
});
const parent = await db.getRepository('AgentEntity').save({
  name: 'ACP receipt QA',
  type: 'acp',
  scopeProjectId: project.id,
  executionSequence: [],
});
const id = randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', '');
await db.query(
  'INSERT INTO acp_delegation_invocation(id,projectId,principalId,runId,callerId,inputHash,state,result,targets,createdAt) VALUES(?,?,?,?,?,?,?,NULL,?,?)',
  [id, project.id, settings.activeAccountId ?? settings.id, randomUUID(), parent.id, 'synthetic-fixture-hash', 'running', '[]', new Date().toISOString()],
);
const vite = await createServer({
  appType: 'spa',
  root: path.resolve('src/client/lilka'),
  configFile: false,
  cacheDir: runtime.cacheDir,
  plugins: [(await import('@vitejs/plugin-react')).default()],
  resolve: {
    alias: {
      '@': path.resolve('src'),
      '@brand': path.resolve('src/assets/brand'),
      '@client': path.resolve('src/client'),
      '@server': path.resolve('src/server'),
      '@shared': path.resolve('src/server/shared'),
    },
  },
  server: {
    port: 5177,
    strictPort: true,
    proxy: { '/trpc': { target: baseUrl, changeOrigin: true } },
  },
  optimizeDeps: { exclude: ['monaco-editor'] },
});
await vite.listen();
await writeFile(
  path.join(directory, 'metadata.json'),
  JSON.stringify(
    {
      baseUrl,
      uiUrl: 'http://localhost:5177',
      projectId: project.id,
      callerId: parent.id,
      receiptId: id,
      databasePath: path.join(directory, 'fixture.sqlite'),
      route: `/projects/${project.id}/harness/workshop/agents`,
    },
    null,
    2,
  ),
);
console.log('Receipt UI fixture ready; metadata in /tmp/lilka-phase4-receipts-ui/metadata.json');
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, async () => {
    await vite.close();
    await app.close();
    process.exit(0);
  });
