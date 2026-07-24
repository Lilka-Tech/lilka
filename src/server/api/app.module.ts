import * as os from 'node:os';
import * as path from 'node:path';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { AgencyCatalogModule } from './agency-catalog/agency-catalog.module';
import { AppearanceModule } from './appearance/appearance.module';
import { CatalogPublishingModule } from './catalog-publishing/catalog-publishing.module';
import { ProjectsModule } from './projects/projects.module';
import { SkillCatalogModule } from './skill-catalog/skill-catalog.module';
import { MarketplaceTrpcContext } from './users/inbound/middlewares/marketplace-trpc.context';
import { UsersModule } from './users/users.module';

const OrmModule = TypeOrmModule.forRoot({
  type: 'sqlite',
  database: path.join(os.homedir(), '.lilka', 'lilka-api.db'),
  autoLoadEntities: true,
  synchronize: process.env.NODE_ENV !== 'production',
});

const pinoTransport = process.env.NODE_ENV === 'PRD'
  ? {}
  : { transport: { target: 'pino-pretty', options: { singleLine: true } } };

const LogModule = LoggerModule.forRoot({
  pinoHttp: {
    ...pinoTransport,
  },
});

@Module({
  imports: [
    TRPCModule.forRoot({ context: MarketplaceTrpcContext }),
    LogModule,
    OrmModule,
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
