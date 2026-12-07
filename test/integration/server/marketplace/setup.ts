import * as path from 'node:path';
import { FastifyAdapter } from '@nestjs/platform-fastify';

import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';

import { LoggerModule } from 'nestjs-pino';

const entitiesPaths = [
  path.join(__dirname, '../../../../src/server/api/**/*.entity{.ts,.js}'),
  path.join(__dirname, '../../../../src/server/marketplace/**/*.entity{.ts,.js}'),
  path.join(__dirname, '../../../../src/server/apps/coding-agents/**/*.entity{.ts,.js}'),
];

export async function createTestApp(modules: any[] = [], overrides: Array<{ provide: unknown; useValue: unknown }> = []) {
  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({
        type: 'sqlite',
        database: ':memory:',
        entities: entitiesPaths,
        synchronize: true,
        autoLoadEntities: false,
      }),
      LoggerModule.forRoot(),

      ...modules,
    ],
  });

  for (const override of overrides) {
    builder.overrideProvider(override.provide).useValue(override.useValue);
  }

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication(new FastifyAdapter());
  await app.init();
  return { app, moduleRef };
}
