import * as path from 'node:path';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';

import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { TRPCModule } from 'nestjs-trpc';
import { AuthModule } from '@/server/api/auth/auth.module';
import { UserEntity } from '@/server/api/users/domain/entities/user.entity';
import { MarketplaceTrpcContext } from '@/server/api/users/inbound/middlewares/marketplace-trpc.context';

const entitiesPath = path.join(__dirname, '../../../src/server/api/**/*.entity{.ts,.js}');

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
        AuthModule,
        TypeOrmModule.forFeature([UserEntity]),

        ...modules,
      ],
      providers: [MarketplaceTrpcContext],
    });

    const moduleRef = await builder.compile();
    const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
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
