import type { FastifyCorsOptions } from '@fastify/cors';
import { Logger as NestLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';

export interface CreateNestAppCorsOptions {
  origin?: FastifyCorsOptions['origin'];
  credentials?: boolean;
}

export interface CreateNestAppOptions {
  rawBodyRoutes?: string[];
  cors?: CreateNestAppCorsOptions | false;
}

export class CreateNestAppHelper {
  static async create<TModule>(module: TModule, options: CreateNestAppOptions = {}): Promise<NestFastifyApplication> {
    const compactLogs = process.env.LILKA_COMPACT_LOGS === 'true';
    if (compactLogs) {
      NestLogger.overrideLogger(['error', 'warn']);
    }

    const app = await NestFactory.create<NestFastifyApplication>(module as Parameters<typeof NestFactory.create>[0], new FastifyAdapter(), {
      // Buffering replays the entire module/route inventory through Pino once
      // the application logger is attached.
      bufferLogs: !compactLogs,
      // nestjs-trpc registers hundreds of routes before nestjs-pino takes over.
      // Keep those bootstrap messages aligned with the embedded-terminal-safe
      // development log level instead of flooding stdout first.
      // Do not buffer and replay Nest's module/route inventory. Application
      // logging is attached below and keeps its configured `info` level.
      logger: compactLogs ? ['error', 'warn'] : undefined,
    });

    if (options.rawBodyRoutes?.length) {
      const rawBody = (await import('fastify-raw-body')).default;
      await app.register(rawBody, { field: 'rawBody', global: false, routes: options.rawBodyRoutes });
    }

    app.useLogger(app.get(Logger));
    CreateNestAppHelper.configureCors(app, options.cors);

    return app;
  }

  private static configureCors(app: NestFastifyApplication, option: CreateNestAppOptions['cors']): void {
    const cors = option ?? { origin: true, credentials: false };
    if (cors === false) return;
    app.enableCors({
      origin: cors.origin ?? true,
      methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
      credentials: cors.credentials ?? false,
    });
  }
}
