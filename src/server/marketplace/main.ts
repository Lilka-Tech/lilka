import { NestAppFactory } from '@/server/shared/helpers/create-nest-app.helper';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestAppFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 3001, '0.0.0.0');
}
bootstrap();
