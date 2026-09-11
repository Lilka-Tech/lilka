import { ConsoleLogger, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { compactLogMethod } from '@/server/shared/helpers/compact-log-method.helper';
import { localizeServerError } from '@/server/shared/i18n/server-messages';
import { DatabaseReadinessService } from '@/server/shared/modules/runtime/database-readiness.service';
import { AgencyCatalogModule } from './agency-catalog/agency-catalog.module';
import { AppearanceModule } from './appearance/appearance.module';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { CatalogPublishingModule } from './catalog-publishing/catalog-publishing.module';
import { CloudModule } from './cloud/cloud.module';
import { CloudTasksModule } from './cloud-tasks/cloud-tasks.module';
import { MarketplaceModule } from './marketplace/marketplace.module';
import { ProjectsModule } from './projects/projects.module';
import { createApiDatabaseOptions, requireApiAuthSecrets } from './shared/api-database.config';
import { ApiHealthController } from './shared/api-health.controller';
import { PublicApiExceptionFilter } from './shared/public-api-exception.filter';
import { SkillCatalogModule } from './skill-catalog/skill-catalog.module';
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
      logger: trpcLogger,
      errorFormatter({ shape }) {
        const localized = localizeServerError(shape.message);
        return { ...shape, message: localized.message, data: { ...shape.data, ...(localized.domainCode ? { domainCode: localized.domainCode } : {}) } };
      },
    }),
    LogModule,
    OrmModule,
    AuthModule,
    CatalogPublishingModule,
    CloudModule,
    CloudTasksModule,
    UsersModule,
    SkillCatalogModule,
    AgencyCatalogModule,
    AppearanceModule,
    ProjectsModule,
    TenancyModule,
    BillingModule,
    MarketplaceModule,
  ],
  controllers: [ApiHealthController],
  providers: [DatabaseReadinessService, MarketplaceTrpcContext, { provide: APP_FILTER, useClass: PublicApiExceptionFilter }],
})
export class AppModule {}
