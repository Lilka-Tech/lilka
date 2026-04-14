import { type INestApplication, type LogLevel, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';

export interface CreateNestAppOptions {
  logLevels?: LogLevel[];
  bufferLogs?: boolean;
  disableValidationPipe?: boolean;
  configure?: (app: NestFastifyApplication) => void | Promise<void>;
}

export class NestAppFactory {
  static async create<TModule>(
    module: TModule,
    options: CreateNestAppOptions = {},
  ): Promise<NestFastifyApplication> {
    const app = await NestFactory.create<NestFastifyApplication>(
      module as Parameters<typeof NestFactory.create>[0],
      new FastifyAdapter(),
      {
        bufferLogs: options.bufferLogs ?? true,
        logger: options.logLevels ?? ['log', 'error', 'warn', 'debug', 'verbose'],
      },
    );

    app.useLogger(app.get(Logger));

    if (!options.disableValidationPipe) {
      app.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          transform: true,
          forbidNonWhitelisted: false,
        }),
      );
    }

    app.enableShutdownHooks();

    if (options.configure) {
      await options.configure(app);
    }

    return app;
  }
}

export type { INestApplication, NestFastifyApplication };
