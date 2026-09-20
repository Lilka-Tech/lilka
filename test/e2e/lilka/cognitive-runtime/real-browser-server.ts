/** Opt-in isolated full Client + real local model runtime for cognitive-policy browser validation. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isolateServerRuntime } from '../isolated-server-runtime';

async function main() {
  if (process.env.LILKA_COGNITIVE_LMSTUDIO !== '1') throw new Error('Set LILKA_COGNITIVE_LMSTUDIO=1 to run actual local inference');
  const runtime = isolateServerRuntime();
  const { createRealLmStudioHarness } = await import('../../../fixtures/cognitive-runtime/real-lmstudio-harness');
  const probe = await createRealLmStudioHarness();
  const modelName = probe.modelName;
  const modelBaseUrl = probe.model.provider.baseUrl;
  await probe.close();
  const { createE2EApp, e2eModules } = await import('../setup');
  const { DataSource } = await import('typeorm');
  const { CreateProviderUseCase } = await import('@/server/lilka/providers/domain/use-cases/create-provider.use-case');
  const { CreateModelUseCase } = await import('@/server/lilka/models/domain/use-cases/create-model.use-case');
  const { CreateAgentUseCase } = await import('@/server/lilka/agents/domain/use-cases/create-agent.use-case');
  const { ProjectEntity } = await import('@/server/lilka/projects/domain/entities/project.entity');
  const { LinkAgentToProjectUseCase } = await import('@/server/lilka/projects/domain/use-cases/link-agent-to-project.use-case');
  const { ProviderName } = await import('@/server/shared/enums/ai/provider-name.enum');
  const { createServer } = await import('vite');
  const { AppearanceBackgroundsModule } = await import('@/server/lilka/appearance-backgrounds/appearance-backgrounds.module');
  const { GitStatusModule } = await import('@/server/lilka/git-status/git-status.module');
  const { app, baseUrl } = await createE2EApp([...Object.values(e2eModules), AppearanceBackgroundsModule, GitStatusModule], { runToolBootstrap: true });
  const provider = await app.get(CreateProviderUseCase).execute({ name: ProviderName.LMSTUDIO, baseUrl: modelBaseUrl, apiKey: '' });
  const model = await app
    .get(CreateModelUseCase)
    .execute({ providerId: provider.id, name: modelName, supportsStreaming: true, supportsTools: true, contextWindow: 16384 });
  const db = app.get(DataSource);
  const workspace = resolve(runtime.directory, 'workspace');
  mkdirSync(workspace, { recursive: true });
  const project = await db.getRepository(ProjectEntity).save({
    name: 'Cognitive Runtime Browser',
    localFolderPath: workspace,
    injectMemoryContext: false,
    harnessAdoptionStatus: 'declined',
    harnessSharingEnabled: false,
  });
  const agent = await app.get(CreateAgentUseCase).execute({
    name: 'Cognitive Browser Agent',
    description: 'Isolated actual local model validation',
    modelId: model.id,
    systemPrompt:
      'Follow the user task precisely. For a requested literal verification marker, answer only that marker. Do not use tools unless the task asks for them.',
    injectMemoryContext: false,
    toolCallPermissions: [],
  });
  await app.get(LinkAgentToProjectUseCase).execute({ projectId: project.id, agentId: agent.id });
  const vite = await createServer({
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
    server: { host: '127.0.0.1', port: 5188, strictPort: true, proxy: { '/trpc': { target: baseUrl, changeOrigin: true, timeout: 0, proxyTimeout: 0 } } },
    optimizeDeps: { exclude: ['monaco-editor'] },
  });
  await vite.listen();
  const address = vite.httpServer?.address();
  if (!address || typeof address === 'string') throw new Error('Browser server did not bind a TCP port');
  const metadata = {
    backend: baseUrl,
    frontend: `http://127.0.0.1:${address.port}`,
    agentId: agent.id,
    projectId: project.id,
    modelId: model.id,
    modelName,
    runtime: runtime.directory,
    pid: process.pid,
  };
  writeFileSync('/tmp/lilka-cognitive-browser-server.json', JSON.stringify(metadata, null, 2));
  console.log(JSON.stringify(metadata));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
