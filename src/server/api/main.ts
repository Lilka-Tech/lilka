import { CreateNestAppHelper } from '@/server/shared/helpers/create-nest-app.helper';
import { NestShutdownHelper } from '@/server/shared/helpers/nest-shutdown.helper';
import { AppModule } from './app.module';
import { runApiMigrations } from './database/data-source';
import { shouldRunApiMigrationsOnStart } from './shared/api-database.config';

async function bootstrap() {
  const startedAt = performance.now();
  if (shouldRunApiMigrationsOnStart()) {
    const migrationsStartedAt = performance.now();
    await runApiMigrations();
    // #region agent log
    fetch('http://127.0.0.1:7458/ingest/e4441d6a-1523-4df8-be51-b735a8259798', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '853203' },
      body: JSON.stringify({
        sessionId: '853203',
        runId: process.env.LILKA_DEBUG_BOOT_RUN_ID ?? 'pre-fix',
        hypothesisId: 'D',
        location: 'src/server/api/main.ts:bootstrap',
        message: 'api-server-migrations-done',
        data: { migrationsMs: Math.round(performance.now() - migrationsStartedAt) },
        timestamp: Date.now(),
      }),
    }).catch(() => {});
    // #endregion
  }

  const createStartedAt = performance.now();
  const app = await CreateNestAppHelper.create(AppModule, {
    rawBodyRoutes: ['/webhook/stripe', '/webhook/stripe-marketplace'],
  });
  const createMs = Math.round(performance.now() - createStartedAt);
  NestShutdownHelper.register(app);
  const listenStartedAt = performance.now();
  await app.listen(process.env.PORT ?? 3001, '0.0.0.0');
  // #region agent log
  fetch('http://127.0.0.1:7458/ingest/e4441d6a-1523-4df8-be51-b735a8259798', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Debug-Session-Id': '853203' },
    body: JSON.stringify({
      sessionId: '853203',
      runId: process.env.LILKA_DEBUG_BOOT_RUN_ID ?? 'pre-fix',
      hypothesisId: 'D',
      location: 'src/server/api/main.ts:bootstrap',
      message: 'api-server-ready',
      data: {
        createMs,
        listenMs: Math.round(performance.now() - listenStartedAt),
        bootstrapMs: Math.round(performance.now() - startedAt),
      },
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
}

bootstrap();
