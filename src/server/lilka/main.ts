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
  const app = await CreateNestAppHelper.create(AppModule);
  NestShutdownHelper.register(app);

  // The desktop runtime owns local project data (including traces and prompts).
  // Keep that trust boundary on the current OS profile, never the LAN.
  await app.listen(process.env.PORT ?? 3000, '127.0.0.1');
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
      port: Number(process.env.PORT ?? 3000),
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
