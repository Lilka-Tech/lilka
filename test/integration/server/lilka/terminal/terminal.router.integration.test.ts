import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { TerminalRouter } from '@/server/lilka/terminal/inbound/routers/terminal.router';
import { TerminalModule } from '@/server/lilka/terminal/terminal.module';
import { createTestApp } from '../setup';
import { DataSource } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';
import { TigRootService } from '@/server/lilka/tig/domain/services/tig-root.service';

let app: any;
let terminalRouter: TerminalRouter;
let projectId: string;

beforeAll(async () => {
  const { app: createdApp } = await createTestApp([TerminalModule]);
  app = createdApp;
  terminalRouter = app.get(TerminalRouter);
  const project = await app.get(DataSource).getRepository(ProjectEntity).save({ name: 'Terminal fixture', visibility: ProjectVisibility.PRIVATE, localFolderPath: process.cwd() });
  projectId = project.id;
  const roots = app.get(TigRootService);
  const root = await roots.ensurePrincipal(project.id);
  await roots.ensureProjectMembers(project.id, root.id);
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
      projectId,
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

    const result = terminalRouter.subscribe({ sessionId }, {} as any);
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
      projectId,
    });

    const abortController = new AbortController();
    const subscription = terminalRouter.subscribe({ sessionId: session.id }, { signal: abortController.signal } as any);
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
