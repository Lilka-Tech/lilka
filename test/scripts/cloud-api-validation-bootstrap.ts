/** Temporary VPS validation entrypoint. Final deployment must use api/main.ts. */
import { timingSafeEqual } from 'node:crypto';
import { AppModule } from '@/server/api/app.module';
import { runApiMigrations } from '@/server/api/database/data-source';
import { shouldRunApiMigrationsOnStart } from '@/server/api/shared/api-database.config';
import { CreateNestAppHelper } from '@/server/shared/helpers/create-nest-app.helper';
import { NestShutdownHelper } from '@/server/shared/helpers/nest-shutdown.helper';

async function main() {
  const filename = process.env.CLOUD_FIXTURE_PLAN_FILE;
  const credential = process.env.CLOUD_FIXTURE_MODEL_SECRET;
  if (!filename || !credential) throw new Error('Isolated fixture plan and synthetic credential required');
  const plan = await Bun.file(filename).json();
  if (plan.fixture !== true || !plan.expectedProviderResponse || typeof plan.modelPolicy?.model !== 'string') throw new Error('Invalid isolated fixture plan');
  const deadline = Date.now() + 15 * 60_000;
  const maxCalls = Number(process.env.CLOUD_FIXTURE_MAX_MODEL_CALLS ?? 3);
  if (!Number.isSafeInteger(maxCalls) || maxCalls < 1 || maxCalls > 10) throw new Error('Invalid fixture call budget');
  const delayMs = Number(process.env.CLOUD_FIXTURE_MODEL_DELAY_MS ?? 0);
  if (!Number.isSafeInteger(delayMs) || delayMs < 0 || delayMs > 10_000) throw new Error('Invalid fixture model delay');
  let calls = 0;
  if (shouldRunApiMigrationsOnStart()) await runApiMigrations();
  const app = await CreateNestAppHelper.create(AppModule, {
    rawBodyRoutes: ['/webhook/stripe', '/webhook/stripe-marketplace'],
  });
  const server = app.getHttpAdapter().getInstance();
  server.post('/v1/chat/completions', { bodyLimit: 32_000 }, async (request: any, reply: any) => {
    const supplied = Buffer.from(request.headers.authorization ?? '');
    const expected = Buffer.from(`Bearer ${credential}`);
    reply.header('cache-control', 'no-store');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return reply.code(401).send({ error: 'Unauthorized' });
    if (Date.now() >= deadline) return reply.code(410).send({ error: 'Fixture expired' });
    if (request.body?.model !== plan.modelPolicy.model || !Array.isArray(request.body?.messages))
      return reply.code(400).send({ error: 'Fixture model required' });
    if (calls >= maxCalls) return reply.code(429).send({ error: 'Fixture call budget exhausted' });
    calls++;
    console.log(JSON.stringify({ fixtureModelCall: calls, maxCalls }));
    if (delayMs) await Bun.sleep(delayMs);
    return plan.expectedProviderResponse;
  });
  NestShutdownHelper.register(app);
  await app.listen(process.env.PORT ?? 3001, '0.0.0.0');
}
main().catch(() => {
  console.error('Isolated API validation bootstrap failed');
  process.exit(1);
});
