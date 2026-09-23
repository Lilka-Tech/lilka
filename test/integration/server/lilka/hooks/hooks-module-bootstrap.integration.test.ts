import { afterEach, describe, expect, it } from 'bun:test';
import { Test, type TestingModule } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import { AppModule } from '@/server/lilka/app.module';
import { HookReactionDispatcher, ReactionActionHandlerRegistry } from '@/server/lilka/hooks/application/reactions';
import { HookActionEntity, HookDefinitionEntity, HookReactionDispatchEntity } from '@/server/lilka/hooks/domain';
import { HooksModule } from '@/server/lilka/hooks/hooks.module';
import { GlobalModule } from '@/server/shared/modules/global.module';
import { lilkaSqliteTypeOrmRoot } from '../../../../shared/lilka-sqlite-test-db';

describe('HooksModule reaction bootstrap', () => {
  let module: TestingModule | undefined;
  afterEach(async () => {
    await module?.close();
  });
  const compile = async () =>
    (module = await Test.createTestingModule({
      imports: [TypeOrmModule.forRoot(lilkaSqliteTypeOrmRoot()), GlobalModule, LoggerModule.forRoot({ pinoHttp: { level: 'silent' } }), HooksModule],
    }).compile());
  it('compiles with concrete publisher and executor bindings', async () => {
    const ready = await compile();
    expect(ready.get(HookReactionDispatcher)).toBeInstanceOf(HookReactionDispatcher);
  });
  it('keeps HooksModule imported by AppModule', () => {
    const imports = Reflect.getMetadata('imports', AppModule) as unknown[];
    expect(imports).toContain(HooksModule);
  });
  it('delivers publish through worker to one registered Action effect', async () => {
    const ready = await compile();
    await ready.init();
    const db = ready.get(DataSource);
    const definitions = db.getRepository(HookDefinitionEntity);
    const actions = db.getRepository(HookActionEntity);
    const dispatches = db.getRepository(HookReactionDispatchEntity);
    const definition = await definitions.save(
      definitions.create({
        ownerType: 'project',
        ownerId: 'p1',
        boundary: 'run',
        phase: 'after',
        resolution: 'compose',
        enabled: true,
        order: 0,
        condition: null,
        revision: 1,
        migrationSource: null,
      }),
    );
    const action = await actions.save(
      actions.create({
        hookDefinitionId: definition.id,
        kind: 'transform',
        enabled: true,
        order: 0,
        condition: null,
        revision: 1,
        config: { id: 'x', kind: 'transform', enabled: true, order: 0, condition: null, transform: { type: 'transform', id: 'reaction' }, config: {} },
        failurePolicy: { kind: 'continue' },
      }),
    );
    const effects: string[] = [];
    ready.get(ReactionActionHandlerRegistry).register('transform', async (value) => {
      effects.push(value.id);
    });
    const dispatcher = ready.get(HookReactionDispatcher);
    const row = await dispatcher.enqueue({ id: 'dispatch-1', hookExecutionId: 'execution-1', actionId: action.id });
    for (let attempt = 0; attempt < 20 && effects.length === 0; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(effects).toEqual([action.id]);
    expect(await dispatches.findOneByOrFail({ id: row.id })).toMatchObject({ status: 'completed', attempt: 1 });
  });
});
