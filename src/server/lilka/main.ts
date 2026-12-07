import { writeFileSync } from 'node:fs';
import { AppRouterHost } from 'nestjs-trpc';
import { CreateNestAppHelper } from '@/server/shared/helpers/create-nest-app.helper';
import { installHttpOwnership } from '@/server/shared/helpers/http/install-http-ownership';
import { isAllowedLocalHost, isAllowedLocalOrigin } from '@/server/shared/helpers/http/local-origin-policy';
import { attachLocalSubscriptions } from '@/server/shared/helpers/http/local-subscriptions';
import { NestShutdownHelper } from '@/server/shared/helpers/nest-shutdown.helper';
import { AppModule } from './app.module';
import { DesktopTrpcContext } from './user-settings/inbound/middlewares/desktop-trpc.context';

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
  const app = await CreateNestAppHelper.create(AppModule, {
    cors: {
      origin: (origin, callback) => callback(null, isAllowedLocalOrigin(origin)),
      credentials: true,
    },
  });
  const fastify = app.getHttpAdapter().getInstance();
  fastify.addHook('onRequest', async (request, reply) => {
    if (!isAllowedLocalHost(request.headers.host)) await reply.code(403).send({ error: 'FORBIDDEN_HOST' });
  });
  installHttpOwnership(fastify);
  NestShutdownHelper.register(app);

  // The desktop runtime owns local project data (including traces and prompts).
  // Keep that trust boundary on the current OS profile, never the LAN.
  // The desktop supervisor reserves a free port and passes it in PORT, which
  // decouples the client from any fixed port. 3000 remains the standalone
  // default for `bun run` outside the packaged app.
  const requestedPort = Number(process.env.PORT ?? 3000);
  await app.init();
  const subscriptions = attachLocalSubscriptions(app.getHttpServer(), app.get(AppRouterHost).appRouter, () => app.get(DesktopTrpcContext).create());
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('preClose', async () => subscriptions.close());
  await app.listen(requestedPort, '127.0.0.1');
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
