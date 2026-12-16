import * as path from 'node:path';
import type { Provider, Type } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { AuthModule } from '@/server/api/auth/auth.module';
import { ApiHttpExceptionMiddleware } from '@/server/api/shared/api-http-exception.middleware';
import { PublicApiExceptionFilter } from '@/server/api/shared/public-api-exception.filter';
import { formatPublicApiTrpcError } from '@/server/api/shared/public-trpc-error.formatter';
import { UserEntity } from '@/server/api/users/domain/entities/user.entity';
import { MarketplaceTrpcContext } from '@/server/api/users/inbound/middlewares/marketplace-trpc.context';

const entitiesPaths = [
  path.join(__dirname, '../../../../src/server/api/**/*.entity{.ts,.js}'),
  path.join(__dirname, '../../../../src/server/marketplace/**/*.entity{.ts,.js}'),
  path.join(__dirname, '../../../../src/server/marketplace/**/*.entities{.ts,.js}'),
  path.join(__dirname, '../../../../src/server/apps/coding-agents/**/*.entity{.ts,.js}'),
];

export interface ProviderOverride {
  provide: unknown;
  useValue?: unknown;
  useClass?: Type<unknown>;
}

export interface MarketplaceHttpTestAppOptions {
  apiDevAuth?: boolean;
  jwtSecret?: string | null;
  disableBackgroundJobs?: boolean;
  overrides?: ProviderOverride[];
  controllers?: Type<unknown>[];
  providers?: Provider[];
  rawBodyRoutes?: string[];
  usePublicApiErrorMiddleware?: boolean;
}

export interface MarketplaceHttpTestApp {
  app: NestFastifyApplication;
  baseUrl: string;
  moduleRef: TestingModule;
  close: () => Promise<void>;
}

export async function createTestApp(modules: any[] = [], overrides: Array<{ provide: unknown; useValue: unknown }> = []) {
  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({
        type: 'sqlite',
        database: ':memory:',
        entities: entitiesPaths,
        synchronize: true,
        autoLoadEntities: false,
      }),
      LoggerModule.forRoot(),

      ...modules,
    ],
  });

  for (const override of overrides) {
    builder.overrideProvider(override.provide).useValue(override.useValue);
  }

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication(new FastifyAdapter());
  await app.init();
  return { app, moduleRef };
}

export async function createMarketplaceHttpTestApp(modules: any[] = [], options: MarketplaceHttpTestAppOptions = {}): Promise<MarketplaceHttpTestApp> {
  const previousEnv = {
    API_DEV_AUTH: process.env.API_DEV_AUTH,
    API_JWT_SECRET: process.env.API_JWT_SECRET,
    CLOUD_BACKGROUND_JOBS_ENABLED: process.env.CLOUD_BACKGROUND_JOBS_ENABLED,
  };

  const restoreEnv = () => {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };

  if (options.apiDevAuth) process.env.API_DEV_AUTH = 'true';
  else delete process.env.API_DEV_AUTH;

  if (typeof options.jwtSecret === 'string') process.env.API_JWT_SECRET = options.jwtSecret;
  else if (options.jwtSecret === null || options.jwtSecret === undefined) delete process.env.API_JWT_SECRET;

  if (options.disableBackgroundJobs !== false) process.env.CLOUD_BACKGROUND_JOBS_ENABLED = 'false';

  const usePublicErrorMiddleware = options.usePublicApiErrorMiddleware !== false;

  try {
    const trpcOptions = usePublicErrorMiddleware
      ? {
          context: MarketplaceTrpcContext,
          globalMiddlewares: [ApiHttpExceptionMiddleware],
          errorFormatter: formatPublicApiTrpcError,
        }
      : {
          context: MarketplaceTrpcContext,
        };

    const providers: Provider[] = [
      MarketplaceTrpcContext,
      ...(usePublicErrorMiddleware ? [ApiHttpExceptionMiddleware, { provide: APP_FILTER, useClass: PublicApiExceptionFilter }] : []),
      ...(options.providers ?? []),
    ];

    const builder = Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'sqlite',
          database: ':memory:',
          entities: entitiesPaths,
          synchronize: true,
          autoLoadEntities: false,
        }),
        TRPCModule.forRoot(trpcOptions),
        LoggerModule.forRoot({
          pinoHttp: {
            level: 'silent',
            redact: {
              paths: ['req.headers.authorization', 'req.headers.cookie'],
              censor: '[REDACTED]',
            },
          },
        }),
        AuthModule,
        TypeOrmModule.forFeature([UserEntity]),
        ...modules,
      ],
      controllers: options.controllers ?? [],
      providers,
    });

    for (const override of options.overrides ?? []) {
      if (override.useClass) builder.overrideProvider(override.provide).useClass(override.useClass);
      else builder.overrideProvider(override.provide).useValue(override.useValue);
    }

    const moduleRef = await builder.compile();
    const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false });

    if (options.rawBodyRoutes?.length) {
      const rawBody = (await import('fastify-raw-body')).default;
      await app.register(rawBody, { field: 'rawBody', global: false, routes: options.rawBodyRoutes });
    }

    await app.init();
    await app.listen(0, '127.0.0.1');

    const address = app.getHttpServer().address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;

    let closed = false;
    const close = async () => {
      if (closed) return;
      closed = true;
      try {
        await app.close();
      } finally {
        restoreEnv();
      }
    };

    return { app, baseUrl, moduleRef, close };
  } catch (error) {
    restoreEnv();
    throw error;
  }
}
