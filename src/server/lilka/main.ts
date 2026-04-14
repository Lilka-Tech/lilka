import { NestAppFactory } from '@/server/shared/common/bootstrap/create-nest-app';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestAppFactory.create(AppModule);

  // Terminal PTY streaming is handled via the tRPC Subscription in
  // TerminalRouter.subscribe (SSE transport). The legacy raw Fastify
  // WebSocket gateway has been removed as part of the tRPC-only refactor.

  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}
bootstrap();
