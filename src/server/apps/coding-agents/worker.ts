import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { DataSource } from 'typeorm';
import { TenantRunnerStartup } from './runner/outbound/tenant-runner-startup';
import { RunnerModule } from './runner/runner.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(RunnerModule, new FastifyAdapter(), { bufferLogs: true });
  try {
    await TenantRunnerStartup.verify(app.get(DataSource));
    app.enableShutdownHooks();
    await app.listen(Number(process.env.RUNNER_PORT ?? 3002), process.env.RUNNER_HOST ?? '0.0.0.0');
  } catch (error) {
    await app.close();
    throw error;
  }
}

void bootstrap();
