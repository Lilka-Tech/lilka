import rawBody from '@fastify/raw-body';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Logger } from 'nestjs-pino';
import { CreateNestAppOptions } from '../types/nest-options.type';

export class CreateNestAppHelper {
  static async create<TModule>(module: TModule, options: CreateNestAppOptions = {}): Promise<NestFastifyApplication> {
    const app = await NestFactory.create<NestFastifyApplication>(module as Parameters<typeof NestFactory.create>[0], new FastifyAdapter(), {
      bufferLogs: options.bufferLogs ?? true,
      logger: options.logLevels ?? ['log', 'error', 'warn', 'debug', 'verbose'],
    });

    await app.register(rawBody, {
      field: 'rawBody',
      global: false,
      routes: ['/webhook/stripe'],
      runFirst: true,
    });

    app.useLogger(app.get(Logger));

    app.enableCors({
      origin: true,
      methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
      credentials: true,
    });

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
