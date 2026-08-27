import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { RunnerModule } from './runner.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(RunnerModule, new FastifyAdapter(), { bufferLogs: true });
  app.enableShutdownHooks();
  await app.listen(Number(process.env.RUNNER_PORT ?? 3002), process.env.RUNNER_HOST ?? '0.0.0.0');
}

void bootstrap();
