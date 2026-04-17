import * as path from 'node:path';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';

import { LoggerModule } from 'nestjs-pino';

const entitiesPath = path.join(__dirname, '../../../../src/server/marketplace/**/*.entity{.ts,.js}');

export async function createTestApp(modules: any[] = []) {
  const builder = Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({
        type: 'sqlite',
        database: ':memory:',
        entities: [entitiesPath],
        synchronize: true,
        autoLoadEntities: false,
      }),
      LoggerModule.forRoot(),
      EventEmitterModule.forRoot(),
      ...modules,
    ],
  });

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return { app, moduleRef };
}
