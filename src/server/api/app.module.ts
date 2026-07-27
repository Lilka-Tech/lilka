import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { AgencyCatalogModule } from './agency-catalog/agency-catalog.module';
import { AppearanceModule } from './appearance/appearance.module';
import { AuthModule } from './auth/auth.module';
import { CatalogPublishingModule } from './catalog-publishing/catalog-publishing.module';
import { ProjectsModule } from './projects/projects.module';
import { createApiDatabaseOptions, requireApiAuthSecrets } from './shared/api-database.config';
import { SkillCatalogModule } from './skill-catalog/skill-catalog.module';
import { MarketplaceTrpcContext } from './users/inbound/middlewares/marketplace-trpc.context';
import { UsersModule } from './users/users.module';

requireApiAuthSecrets();

const OrmModule = TypeOrmModule.forRoot(createApiDatabaseOptions());

const pinoTransport = process.env.NODE_ENV === 'PRD' ? {} : { transport: { target: 'pino-pretty', options: { singleLine: true } } };

const LogModule = LoggerModule.forRoot({
  pinoHttp: {
    ...pinoTransport,
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie'],
      censor: '[REDACTED]',
    },
  },
});

@Module({
  imports: [
    TRPCModule.forRoot({ context: MarketplaceTrpcContext }),
    LogModule,
    OrmModule,
    AuthModule,
    CatalogPublishingModule,
    UsersModule,
    SkillCatalogModule,
    AgencyCatalogModule,
    AppearanceModule,
    ProjectsModule,
  ],
  providers: [MarketplaceTrpcContext],
})
export class AppModule {}
