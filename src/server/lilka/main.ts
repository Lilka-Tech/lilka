import { writeFileSync } from 'node:fs';
import { CreateNestAppHelper } from '@/server/shared/helpers/create-nest-app.helper';
import { NestShutdownHelper } from '@/server/shared/helpers/nest-shutdown.helper';
import { AppModule } from './app.module';

let fatalExitStarted = false;

function exitAfterFatalError(kind: 'uncaughtException' | 'unhandledRejection', error: unknown): void {
  if (fatalExitStarted) return;
  fatalExitStarted = true;
  const details = error instanceof Error ? error.stack || error.message : String(error);
  console.error(JSON.stringify({ event: 'lilka-server-fatal', kind, details, pid: process.pid }));
  // A partially failed process is not safe to keep serving requests. The
  // desktop supervisor owns bounded-backoff restart and durable recovery.
  process.exit(1);
}

process.once('uncaughtException', (error) => exitAfterFatalError('uncaughtException', error));
process.once('unhandledRejection', (error) => exitAfterFatalError('unhandledRejection', error));

async function bootstrap() {
  const startedAt = performance.now();
  // #region agent log
  fetch('http://127.0.0.1:7458/ingest/e4441d6a-1523-4df8-be51-b735a8259798', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '853203' },
    body: JSON.stringify({
      sessionId: '853203',
      runId: process.env.LILKA_DEBUG_BOOT_RUN_ID ?? 'pre-fix',
      hypothesisId: 'B',
      location: 'src/server/lilka/main.ts:bootstrap',
      message: 'lilka-server-bootstrap-start',
      data: { pid: process.pid },
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
  const createStartedAt = performance.now();
  const app = await CreateNestAppHelper.create(AppModule);
  const createMs = Math.round(performance.now() - createStartedAt);
  // #region agent log
  fetch('http://127.0.0.1:7458/ingest/e4441d6a-1523-4df8-be51-b735a8259798', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '853203' },
    body: JSON.stringify({
      sessionId: '853203',
      runId: process.env.LILKA_DEBUG_BOOT_RUN_ID ?? 'pre-fix',
      hypothesisId: 'B',
      location: 'src/server/lilka/main.ts:bootstrap',
      message: 'lilka-server-nest-create-done',
      data: { createMs, pid: process.pid },
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
  NestShutdownHelper.register(app);

  // The desktop runtime owns local project data (including traces and prompts).
  // Keep that trust boundary on the current OS profile, never the LAN.
  // The desktop supervisor reserves a free port and passes it in PORT, which
  // decouples the client from any fixed port. 3000 remains the standalone
  // default for `bun run` outside the packaged app.
  const requestedPort = Number(process.env.PORT ?? 3000);
  const listenStartedAt = performance.now();
  await app.listen(requestedPort, '127.0.0.1');
  const listenMs = Math.round(performance.now() - listenStartedAt);
  // #region agent log
  fetch('http://127.0.0.1:7458/ingest/e4441d6a-1523-4df8-be51-b735a8259798', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '853203' },
    body: JSON.stringify({
      sessionId: '853203',
      runId: process.env.LILKA_DEBUG_BOOT_RUN_ID ?? 'pre-fix',
      hypothesisId: 'B',
      location: 'src/server/lilka/main.ts:bootstrap',
      message: 'lilka-server-listen-done',
      data: { listenMs, port: requestedPort, pid: process.pid },
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
  // Resolve the port the server actually bound to and publish it. The desktop
  // main process reads this endpoint file to point the renderer at the exact
  // port, so the client never depends on a hardcoded port.
  const address = app.getHttpServer().address();
  const boundPort = typeof address === 'object' && address ? address.port : requestedPort;

  const endpointFile = process.env.LILKA_DESKTOP_ENDPOINT_FILE;
  if (endpointFile) {
    try {
      writeFileSync(endpointFile, JSON.stringify({ host: '127.0.0.1', port: boundPort, pid: process.pid }), { mode: 0o600 });
    } catch (error) {
      console.error(JSON.stringify({ event: 'lilka-server-endpoint-write-failed', details: error instanceof Error ? error.message : String(error) }));
    }
  }

  const desktopParentPid = Number(process.env.LILKA_DESKTOP_PARENT_PID);
  if (Number.isInteger(desktopParentPid) && desktopParentPid > 0) {
    let parentShutdownStarted = false;
    setInterval(async () => {
      try {
        process.kill(desktopParentPid, 0);
      } catch {
        if (parentShutdownStarted) return;
        parentShutdownStarted = true;
        try {
          await app.close();
        } finally {
          process.exit(0);
        }
      }
    }, 1_000).unref();
  }
  console.info(
    JSON.stringify({
      event: 'lilka-server-ready',
      version: process.env.LILKA_APP_VERSION ?? 'development',
      port: boundPort,
      bootstrapMs: Math.round(performance.now() - startedAt),
      pid: process.pid,
    }),
  );

  if (process.env.LILKA_DEV_COMPACT_MEMORY === 'true') {
    for (const delay of [1_000, 5_000]) setTimeout(() => Bun.gc(true), delay).unref();
  }
}

bootstrap().catch((error) => {
  console.error('Lilka server failed to start:', error instanceof Error ? error.message : String(error));
  process.exit(1);
});
