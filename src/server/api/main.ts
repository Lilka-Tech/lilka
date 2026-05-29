import { CreateNestAppHelper } from '@/server/shared/helpers/create-nest-app.helper';
import { NestShutdownHelper } from '@/server/shared/helpers/nest-shutdown.helper';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await CreateNestAppHelper.create(AppModule);
  NestShutdownHelper.register(app);
  await app.listen(process.env.PORT ?? 3001, '0.0.0.0');
}

const bootstrapHold = setTimeout(() => undefined, 2 ** 31 - 1);

bootstrap()
  .then(() => clearTimeout(bootstrapHold))
  .catch((error) => {
    clearTimeout(bootstrapHold);
    console.error(error);
    process.exit(1);
  });
