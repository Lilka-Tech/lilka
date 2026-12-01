/** Reopen sanitized persisted chats for UI inspection. This fixture cannot start generation. */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { isolateServerRuntime } from '../e2e/lilka/isolated-server-runtime';

const runtime = isolateServerRuntime();
const outputDirectory = resolve(process.env.LILKA_NATIVE_INSPECT_OUTPUT_DIR ?? 'output/playwright/native-subagent-rerun');
const snapshotPath = resolve(process.env.LILKA_NATIVE_INSPECT_SNAPSHOT ?? join(outputDirectory, 'validation-sanitized.sqlite'));
const databasePath = join(runtime.directory, 'inspection.sqlite');
copyFileSync(snapshotPath, databasePath);
const { createChatE2EServer } = await import('../e2e/lilka/chat/setup');
const { DataSource } = await import('typeorm');
const { ConversationGenerationRunService } = await import('@/server/lilka/messages/domain/services/conversation-generation-run.service');
const { app, baseUrl } = await createChatE2EServer({ realProvider: true, databasePath });
const db = app.get(DataSource);
const inspectionWorkspace = join(runtime.directory, 'workspace');
mkdirSync(inspectionWorkspace, { recursive: true });
await db.getRepository('ProjectEntity').createQueryBuilder().update().set({ localFolderPath: inspectionWorkspace }).execute();
const generation = app.get(ConversationGenerationRunService);
generation.start = async () => {
  throw new Error('INSPECTION_ONLY_GENERATION_DISABLED');
};
await db.getRepository('UserSettingsEntity').createQueryBuilder().update().set({ activeAccountId: null }).execute();
const conversations = await db.getRepository('ConversationEntity').find();
const messages = await db.getRepository('MessageEntity').count();
const projects = await db.getRepository('ProjectEntity').find();
const control = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    if (new URL(request.url).pathname === '/__inspection/status')
      return Response.json({
        generationDisabled: true,
        conversations: await db.getRepository('ConversationEntity').find(),
        messages: await db.getRepository('MessageEntity').count(),
      });
    return new Response('Not found', { status: 404 });
  },
});
const port = Number(process.env.LILKA_NATIVE_INSPECT_UI_PORT ?? 5186);
const vite = await createServer({
  appType: 'spa',
  root: resolve('src/client/lilka'),
  configFile: false,
  cacheDir: runtime.cacheDir,
  plugins: [(await import('@vitejs/plugin-react')).default()],
  resolve: {
    alias: {
      '@': resolve('src'),
      '@brand': resolve('src/assets/brand'),
      '@client': resolve('src/client'),
      '@server': resolve('src/server'),
      '@shared': resolve('src/server/shared'),
    },
  },
  server: {
    host: '127.0.0.1',
    port,
    strictPort: true,
    proxy: { '/trpc': { target: baseUrl, changeOrigin: true }, '/__inspection': { target: `http://127.0.0.1:${control.port}`, changeOrigin: true } },
  },
  optimizeDeps: { exclude: ['monaco-editor'] },
});
await vite.listen();
const manifest = {
  ready: true,
  inspectionOnly: true,
  generationDisabled: true,
  snapshotPath,
  databasePath,
  backendUrl: baseUrl,
  uiUrl: `http://127.0.0.1:${port}`,
  projects: projects.map((project) => ({ id: project.id, name: project.name })),
  conversations: conversations.map((conversation) => ({
    id: conversation.id,
    title: conversation.title,
    parentConversationId: conversation.parentConversationId,
  })),
  messageCount: messages,
};
mkdirSync(outputDirectory, { recursive: true });
writeFileSync(join(outputDirectory, 'inspection-manifest.json'), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest));
