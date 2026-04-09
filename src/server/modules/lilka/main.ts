import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import fastifyWebSocket from '@fastify/websocket';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { GeneralExceptionFilter } from '@/middleware/filters/general-exception.filter';
import { registerTerminalWebSocket } from './terminal/inbound/gateways/terminal.gateway';
import { TerminalService } from './terminal/domain/services/terminal.service';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
    bufferLogs: true,
  });

  // biome-ignore lint/correctness/useHookAtTopLevel: NestJS method, not a react hook
  app.useLogger(app.get(Logger));
  app.useGlobalFilters(new GeneralExceptionFilter());

  app.enableCors({
    origin: true,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
  });

  // Register WebSocket support and terminal gateway
  const fastifyInstance = app.getHttpAdapter().getInstance();
  await fastifyInstance.register(fastifyWebSocket);
  const terminalService = app.get(TerminalService);
  registerTerminalWebSocket(fastifyInstance, terminalService);

  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}
bootstrap();
