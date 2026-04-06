import * as path from 'node:path';
import { Logger, type LoggerService, Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { UsersModule } from './modules/users/users.module';
import { ListingsModule } from './modules/listings/listings.module';

const entitiesPath = path.join(__dirname, '**/*.entity{.ts,.js}');

const OrmModule = TypeOrmModule.forRoot({
  type: 'sqlite',
  database: process.env.DATABASE_URL ?? ':memory:',
  entities: [entitiesPath],
  synchronize: true,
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

class DeferredTrpcLogger implements LoggerService {
  log(message: string) { Logger.log(message, 'TRPCModule'); }
  error(message: string, trace?: string) { Logger.error(message, trace, 'TRPCModule'); }
  warn(message: string) { Logger.warn(message, 'TRPCModule'); }
  debug(message: string) { Logger.debug(message, 'TRPCModule'); }
  verbose(message: string) { Logger.verbose(message, 'TRPCModule'); }
}

@Module({
  imports: [
    TRPCModule.forRoot({ logger: new DeferredTrpcLogger() }),
    EventEmitterModule.forRoot(),
    LogModule,
    OrmModule,
    UsersModule,
    ListingsModule,
  ],
})
export class AppModule {}
