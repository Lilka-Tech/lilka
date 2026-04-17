import * as path from 'node:path';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { MarketplaceUserEntity } from '@/server/marketplace/users/domain/entities/marketplace-user.entity';
import { MarketplaceTrpcContext } from '@/server/marketplace/users/inbound/middlewares/marketplace-trpc.context';
import { DeferredTrpcLogger } from '@/server/shared/helpers/deferred-trpc-log.helper';

const entitiesPath = path.join(__dirname, '../../../src/server/marketplace/**/*.entity{.ts,.js}');

export async function createMarketplaceE2EApp(modules: any[] = []) {
  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({
        type: 'sqlite',
        database: ':memory:',
        entities: [entitiesPath],
        synchronize: true,
        autoLoadEntities: false,
      }),
      TRPCModule.forRoot({
        context: MarketplaceTrpcContext,
        logger: new DeferredTrpcLogger(),
      }),
      LoggerModule.forRoot(),
      TypeOrmModule.forFeature([MarketplaceUserEntity]),
      EventEmitterModule.forRoot(),
      ...modules,
    ],
    providers: [MarketplaceTrpcContext],
  });

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  await app.listen(0, '127.0.0.1');

  const address = app.getHttpServer().address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return { app, baseUrl, moduleRef };
}
