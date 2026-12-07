import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import fastifyStatic from '@fastify/static';
import { CreateNestAppHelper } from '@/server/shared/helpers/create-nest-app.helper';
import { NestShutdownHelper } from '@/server/shared/helpers/nest-shutdown.helper';
import { CodingAgentsAppModule } from './app.module';
import { runCodingAgentsMigrations } from './database/data-source';

function shouldRunMigrations(): boolean {
  return process.env.CODING_AGENTS_MIGRATE_ON_START === 'true';
}

async function bootstrap() {
  if (shouldRunMigrations()) await runCodingAgentsMigrations();

  const app = await CreateNestAppHelper.create(CodingAgentsAppModule);
  const uiRoot = process.env.CODING_AGENTS_UI_ROOT ?? join(process.cwd(), 'src/server/apps/coding-agents/ui/dist');
  const hasUi = existsSync(join(uiRoot, 'index.html'));
  if (hasUi) await app.register(fastifyStatic, { root: uiRoot, prefix: '/' });

  NestShutdownHelper.register(app);
  await app.listen(Number(process.env.CODING_AGENTS_PORT ?? 3003), process.env.CODING_AGENTS_HOST ?? '0.0.0.0');
}

void bootstrap();
