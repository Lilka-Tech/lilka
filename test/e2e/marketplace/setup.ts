import * as path from 'node:path';

import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { MarketplaceUserEntity } from '@/server/marketplace/users/domain/entities/marketplace-user.entity';
import { MarketplaceTrpcContext } from '@/server/marketplace/users/inbound/middlewares/marketplace-trpc.context';

const entitiesPath = path.join(__dirname, '../../../src/server/marketplace/**/*.entity{.ts,.js}');

interface MarketplaceE2EOptions {
  apiDevAuth?: boolean;
}

export async function createMarketplaceE2EApp(modules: any[] = [], options: MarketplaceE2EOptions = {}) {
  const previousApiDevAuth = process.env.API_DEV_AUTH;
  if (options.apiDevAuth) {
    process.env.API_DEV_AUTH = 'true';
  } else {
    delete process.env.API_DEV_AUTH;
  }

  try {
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
        }),
        LoggerModule.forRoot(),
        TypeOrmModule.forFeature([MarketplaceUserEntity]),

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
  } finally {
    if (previousApiDevAuth === undefined) {
      delete process.env.API_DEV_AUTH;
    } else {
      process.env.API_DEV_AUTH = previousApiDevAuth;
    }
  }
}
