import { CreateNestAppHelper } from '@/server/shared/helpers/create-nest-app.helper';
import { NestShutdownHelper } from '@/server/shared/helpers/nest-shutdown.helper';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await CreateNestAppHelper.create(AppModule);
  NestShutdownHelper.register(app);

  // The desktop runtime owns local project data (including traces and prompts).
  // Keep that trust boundary on the current OS profile, never the LAN.
  await app.listen(process.env.PORT ?? 3000, '127.0.0.1');

  if (process.env.LILKA_DEV_COMPACT_MEMORY === 'true') {
    for (const delay of [1_000, 5_000]) setTimeout(() => Bun.gc(true), delay).unref();
  }
}

bootstrap();
