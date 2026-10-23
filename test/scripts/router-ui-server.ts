/** Isolated real application and HTTP model transport for router browser regression. */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { isolateServerRuntime } from '../e2e/lilka/isolated-server-runtime';

const runtime = isolateServerRuntime();
const calls: Array<{ model: string; started: number; finished?: number; messages: unknown }> = [];
const transport = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    if (request.method === 'GET') return Response.json(calls);
    const body = (await request.json()) as { model: string; messages: unknown; stream?: boolean };
    const call = { model: body.model, started: Date.now(), finished: undefined as number | undefined, messages: body.messages };
    calls.push(call);
    const answer =
      body.model === 'router-decision-fixture'
        ? JSON.stringify({ action: 'select', candidateIds: ['candidate-2'] })
        : body.model === 'router-candidate-a'
          ? 'ROUTER_DRAFT_A'
          : 'ROUTER_SELECTED_B';
    await Bun.sleep(body.model.startsWith('router-candidate-') ? 100 : 1);
    call.finished = Date.now();
    const completion = {
      id: `fixture-${calls.length}`,
      object: 'chat.completion',
      created: 1,
      model: body.model,
      choices: [{ index: 0, message: { role: 'assistant', content: answer }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
    };
    return Response.json(completion);
  },
});
const { createChatE2EServer } = await import('../e2e/lilka/chat/setup');
const { baseUrl } = await createChatE2EServer({ realProvider: true });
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
  server: { port: 5182, strictPort: true, proxy: { '/trpc': { target: baseUrl, changeOrigin: true } } },
  optimizeDeps: { exclude: ['monaco-editor'] },
});
await vite.listen();
writeFileSync(
  '/tmp/lilka-router-ui-server.json',
  JSON.stringify({ baseUrl, uiUrl: 'http://localhost:5182', transportUrl: `http://127.0.0.1:${transport.port}/v1` }),
);
console.log(JSON.stringify({ ready: true, uiUrl: 'http://localhost:5182', transportPort: transport.port }));
