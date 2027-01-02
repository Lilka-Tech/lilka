import { ConsoleLogger, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { compactLogMethod } from '@/server/shared/helpers/compact-log-method.helper';
import { DatabaseReadinessService } from '@/server/shared/modules/runtime/database-readiness.service';
import { AppRegistryModule } from './app-registry/app-registry.module';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { PapersModule } from './papers/papers.module';
import { ProjectsModule } from './projects/projects.module';
import { createApiDatabaseOptions, requireApiAuthSecrets } from './shared/api-database.config';
import { ApiHealthController } from './shared/api-health.controller';
import { ApiHttpExceptionMiddleware } from './shared/api-http-exception.middleware';
import { PublicApiExceptionFilter } from './shared/public-api-exception.filter';
import { formatPublicApiTrpcError } from './shared/public-trpc-error.formatter';
import { TenancyModule } from './tenancy/tenancy.module';
import { MarketplaceTrpcContext } from './users/inbound/middlewares/marketplace-trpc.context';
import { UsersModule } from './users/users.module';

requireApiAuthSecrets();

const OrmModule = TypeOrmModule.forRoot(createApiDatabaseOptions());

const pinoTransport = process.env.NODE_ENV === 'PRD' ? {} : { transport: { target: 'pino-pretty', options: { singleLine: true } } };

const LogModule = LoggerModule.forRoot({
  pinoHttp: {
    level: process.env.LILKA_LOG_LEVEL ?? 'info',
    autoLogging: process.env.LILKA_COMPACT_LOGS !== 'true',
    quietReqLogger: process.env.LILKA_COMPACT_LOGS === 'true',
    ...(process.env.LILKA_COMPACT_LOGS === 'true' ? { hooks: { logMethod: compactLogMethod } } : {}),
    ...pinoTransport,
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie'],
      censor: '[REDACTED]',
    },
  },
});

const trpcLogger = process.env.LILKA_COMPACT_LOGS === 'true' ? new ConsoleLogger('TRPC', { logLevels: ['error', 'warn'] }) : undefined;

@Module({
  imports: [
    TRPCModule.forRoot({
      context: MarketplaceTrpcContext,
      globalMiddlewares: [ApiHttpExceptionMiddleware],
      logger: trpcLogger,
      errorFormatter: formatPublicApiTrpcError,
    }),
    LogModule,
    OrmModule,
    AppRegistryModule,
    AuthModule,
    UsersModule,
    ProjectsModule,
    TenancyModule,
    BillingModule,
    PapersModule,
  ],
  controllers: [ApiHealthController],
  providers: [ApiHttpExceptionMiddleware, DatabaseReadinessService, MarketplaceTrpcContext, { provide: APP_FILTER, useClass: PublicApiExceptionFilter }],
})
export class AppModule {}
