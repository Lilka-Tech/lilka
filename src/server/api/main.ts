import { CreateNestAppHelper } from '@/server/shared/helpers/create-nest-app.helper';
import { NestShutdownHelper } from '@/server/shared/helpers/nest-shutdown.helper';
import { AppModule } from './app.module';
import { runApiMigrations } from './database/data-source';
import { shouldRunApiMigrationsOnStart } from './shared/api-database.config';

async function bootstrap() {
  if (shouldRunApiMigrationsOnStart()) {
    await runApiMigrations();
  }

  const app = await CreateNestAppHelper.create(AppModule, {
    rawBodyRoutes: ['/webhook/stripe', '/webhook/stripe-marketplace'],
  });
  NestShutdownHelper.register(app);
  await app.listen(process.env.PORT ?? 3001, '0.0.0.0');
}

bootstrap();
