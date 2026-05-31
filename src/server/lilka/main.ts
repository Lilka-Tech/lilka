import { CreateNestAppHelper } from '@/server/shared/helpers/create-nest-app.helper';
import { NestShutdownHelper } from '@/server/shared/helpers/nest-shutdown.helper';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await CreateNestAppHelper.create(AppModule);
  NestShutdownHelper.register(app);

  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}

bootstrap();
