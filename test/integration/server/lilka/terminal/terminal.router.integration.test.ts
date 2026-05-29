import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { FilesystemSnapshotEntity } from '@/server/lilka/filesystem/domain/entities/filesystem-snapshot.entity';
import { TerminalRouter } from '@/server/lilka/terminal/inbound/routers/terminal.router';
import { TerminalModule } from '@/server/lilka/terminal/terminal.module';

let app: any;
let terminalRouter: TerminalRouter;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [
      TypeOrmModule.forRoot({
        type: 'sqlite',
        database: ':memory:',
        entities: [FilesystemSnapshotEntity],
        synchronize: true,
      }),
      LoggerModule.forRoot({
        pinoHttp: { level: 'silent' },
      }),
      TerminalModule,
    ],
  }).compile();

  app = moduleRef.createNestApplication();
  await app.init();
  terminalRouter = app.get(TerminalRouter);
});

afterAll(async () => {
  if (app) {
    await app.close();
  }
});

describe('TerminalRouter integration', () => {
  let sessionId: string;

  it('manages terminal session lifecycle through router', async () => {
    const session = await terminalRouter.createSession({
      cols: 80,
      rows: 24,
      cwd: process.cwd(),
    });
    expect(session.id).toBeDefined();
    sessionId = session.id;

    const sessions = await terminalRouter.listSessions();
    expect(sessions.some((s) => s.id === sessionId)).toBe(true);

    await terminalRouter.write({
      sessionId,
      data: 'ls\n',
    });

    await terminalRouter.resize({
      sessionId,
      cols: 100,
      rows: 30,
    });

    const result = terminalRouter.subscribe({ sessionId });
    expect(result).toBeDefined();

    const deleteResult = await terminalRouter.destroySession({ sessionId });
    expect(deleteResult.success).toBe(true);
    const finalSessions = await terminalRouter.listSessions();
    expect(finalSessions.some((s) => s.id === sessionId)).toBe(false);
  });

  it('subscribe aborts through the tRPC signal', async () => {
    const session = await terminalRouter.createSession({
      cols: 80,
      rows: 24,
      cwd: process.cwd(),
    });

    const abortController = new AbortController();
    const subscription = terminalRouter.subscribe(
      { sessionId: session.id },
      { signal: abortController.signal } as any,
    );
    const next = subscription.next();

    abortController.abort();
    const result = await next;

    expect(result.done).toBe(true);

    await terminalRouter.destroySession({ sessionId: session.id });
  });

  it('subscribeSessions aborts through the tRPC signal', async () => {
    const abortController = new AbortController();
    const subscription = terminalRouter.subscribeSessions({ signal: abortController.signal } as any);
    await subscription.next();
    const pending = subscription.next();

    abortController.abort();
    const result = await pending;

    expect(result.done).toBe(true);
  });
});
