import { Module } from '@nestjs/common';

import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { AppearanceModule } from './appearance/appearance.module';
import { MarketplaceDatabaseConfig } from './config/marketplace-database.config';
import { ListingsModule } from './listings/listings.module';
import { MarketplaceTrpcContext } from './users/inbound/middlewares/marketplace-trpc.context';
import { UsersModule } from './users/users.module';

const OrmModule = TypeOrmModule.forRoot(MarketplaceDatabaseConfig.createTypeOrmOptions());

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
    TRPCModule.forRoot({
      context: MarketplaceTrpcContext,
    }),

    LogModule,
    OrmModule,
    UsersModule,
    ListingsModule,
    AppearanceModule,
  ],
  providers: [MarketplaceTrpcContext],
})
export class AppModule {}
