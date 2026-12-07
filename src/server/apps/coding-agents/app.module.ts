import { ConsoleLogger, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { AuthModule } from '@/server/api/auth/auth.module';
import { BillingModule } from '@/server/api/billing/billing.module';
import { ProjectsModule } from '@/server/api/projects/projects.module';
import { ApiHttpExceptionMiddleware } from '@/server/api/shared/api-http-exception.middleware';
import { PublicApiExceptionFilter } from '@/server/api/shared/public-api-exception.filter';
import { formatPublicApiTrpcError } from '@/server/api/shared/public-trpc-error.formatter';
import { TenancyModule } from '@/server/api/tenancy/tenancy.module';
import { MarketplaceTrpcContext } from '@/server/api/users/inbound/middlewares/marketplace-trpc.context';
import { UsersModule } from '@/server/api/users/users.module';
import { compactLogMethod } from '@/server/shared/helpers/compact-log-method.helper';
import { DatabaseReadinessService } from '@/server/shared/modules/runtime/database-readiness.service';
import { CloudModule } from './cloud/cloud.module';
import { CloudTasksModule } from './cloud-tasks/cloud-tasks.module';
import { CodingAgentsHealthController } from './coding-agents-health.controller';
import { createCodingAgentsDatabaseOptions } from './database/coding-agents-database.config';

const OrmModule = TypeOrmModule.forRoot(createCodingAgentsDatabaseOptions());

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
    AuthModule,
    UsersModule,
    ProjectsModule,
    TenancyModule,
    BillingModule,
    CloudModule,
    CloudTasksModule,
  ],
  controllers: [CodingAgentsHealthController],
  providers: [ApiHttpExceptionMiddleware, DatabaseReadinessService, MarketplaceTrpcContext, { provide: APP_FILTER, useClass: PublicApiExceptionFilter }],
})
export class CodingAgentsAppModule {}
