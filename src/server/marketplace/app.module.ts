import * as path from 'node:path';
import { Module } from '@nestjs/common';

import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { AppEnv } from '@/server/shared/enums/system/app-env.enum';
import { ListingsModule } from './listings/listings.module';
import { MarketplaceUserEntity } from './users/domain/entities/marketplace-user.entity';
import { MarketplaceTrpcContext } from './users/inbound/middlewares/marketplace-trpc.context';
import { UsersModule } from './users/users.module';

const entitiesPath = path.join(__dirname, '**/*.entity{.ts,.js}');

const OrmModule = TypeOrmModule.forRoot({
  type: 'sqlite',
  database: process.env.DATABASE_URL ?? ':memory:',
  entities: [entitiesPath],
  synchronize: process.env.NODE_ENV !== AppEnv.PRD,
  autoLoadEntities: true,
  logging: false,
});

const LogModule = LoggerModule.forRoot({
  pinoHttp: {
    transport: {
      target: 'pino-pretty',
      options: { singleLine: true },
    },
  },
});

@Module({
  imports: [
    TypeOrmModule.forFeature([MarketplaceUserEntity]),
    TRPCModule.forRoot({
      context: MarketplaceTrpcContext,
    }),

    LogModule,
    OrmModule,
    UsersModule,
    ListingsModule,
  ],
  providers: [MarketplaceTrpcContext],
})
export class AppModule {}
