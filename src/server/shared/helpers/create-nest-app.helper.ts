import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import rawBody from 'fastify-raw-body';
import { Logger } from 'nestjs-pino';

export class CreateNestAppHelper {
  static async create<TModule>(module: TModule): Promise<NestFastifyApplication> {
    const app = await NestFactory.create<NestFastifyApplication>(module as Parameters<typeof NestFactory.create>[0], new FastifyAdapter(), {
      bufferLogs: true,
    });

    await app.register(rawBody, {
      field: 'rawBody',
      global: false,
      routes: ['/webhook/stripe'],
    });

    app.useLogger(app.get(Logger));

    app.enableCors({
      origin: true,
      methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
      credentials: true,
    });

    return app;
  }
}
