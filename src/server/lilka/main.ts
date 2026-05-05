import { existsSync } from 'node:fs';
import * as path from 'node:path';
import fastifyStatic from '@fastify/static';
import { CreateNestAppHelper } from '@/server/shared/helpers/create-nest-app.helper';
import { NestShutdownHelper } from '@/server/shared/helpers/nest-shutdown.helper';
import { AppModule } from './app.module';
import { ensureLilkaSqliteSchema } from './database/ensure-lilka-sqlite-schema';

async function bootstrap() {
  await ensureLilkaSqliteSchema();
  const app = await CreateNestAppHelper.create(AppModule);
  NestShutdownHelper.register(app);
  await registerClientStaticRoutes(app);

  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}

async function registerClientStaticRoutes(app: Awaited<ReturnType<typeof CreateNestAppHelper.create>>) {
  const clientDistRoot = path.resolve(process.cwd(), 'dist');
  if (!existsSync(path.join(clientDistRoot, 'index.html'))) return;

  const fastify = app.getHttpAdapter().getInstance();
  await fastify.register(fastifyStatic, {
    root: clientDistRoot,
    prefix: '/',
  });

  fastify.get('/mobile', (_request, reply) => reply.sendFile('index.html'));
  fastify.get('/mobile/*', (_request, reply) => reply.sendFile('index.html'));
}

const bootstrapHold = setTimeout(() => undefined, 2 ** 31 - 1);

bootstrap()
  .then(() => clearTimeout(bootstrapHold))
  .catch((error) => {
    clearTimeout(bootstrapHold);
    console.error(error);
    process.exit(1);
  });
