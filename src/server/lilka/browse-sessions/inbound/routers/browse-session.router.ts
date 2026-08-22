import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { CreateBrowseSessionUseCase } from '../../domain/use-cases/create-browse-session.use-case';
import { QueryBrowseSessionByIdUseCase } from '../../domain/use-cases/query-browse-session-by-id.use-case';
import { QueryBrowseSessionsUseCase } from '../../domain/use-cases/query-browse-sessions.use-case';
import { UpdateBrowseSessionUseCase } from '../../domain/use-cases/update-browse-session.use-case';
import { BrowseCliAdapter } from '../../outbound/adapters/browse-cli.adapter';
import {
  BrowseSessionListResponseSchema,
  BrowseSessionResponseSchema,
  BrowseSessionTestResponseSchema,
  type CreateBrowseSessionDto,
  CreateBrowseSessionSchema,
  type OpenBrowseLoginWindowDto,
  OpenBrowseLoginWindowSchema,
  QueryBrowseSessionByIdSchema,
  QueryBrowseSessionsSchema,
  type TestBrowseSessionDto,
  TestBrowseSessionSchema,
  toBrowseSessionListResponse,
  toBrowseSessionResponse,
  type UpdateBrowseSessionDto,
  UpdateBrowseSessionSchema,
} from '../dtos/browse-session.dto';

@Router()
export class BrowseSessionRouter {
  constructor(
    @InjectPinoLogger(BrowseSessionRouter.name)
    private readonly logger: PinoLogger,
    private readonly queryBrowseSessionsUseCase: QueryBrowseSessionsUseCase,
    private readonly queryBrowseSessionByIdUseCase: QueryBrowseSessionByIdUseCase,
    private readonly createBrowseSessionUseCase: CreateBrowseSessionUseCase,
    private readonly updateBrowseSessionUseCase: UpdateBrowseSessionUseCase,
    private readonly browseCliAdapter: BrowseCliAdapter,
  ) {}

  @Query({ input: QueryBrowseSessionsSchema, output: BrowseSessionListResponseSchema })
  async queryBrowseSessions(@Input() input?: Parameters<QueryBrowseSessionsUseCase['execute']>[0]) {
    this.logger.debug(`input=${JSON.stringify(input ?? {})}`);
    const sessions = await this.queryBrowseSessionsUseCase.execute(input);
    this.logger.debug(`completed count=${sessions.length}`);
    return toBrowseSessionListResponse(sessions);
  }

  @Query({ input: QueryBrowseSessionByIdSchema, output: BrowseSessionResponseSchema.nullable() })
  async queryBrowseSessionById(@Input() input: { id: string }) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    const session = await this.queryBrowseSessionByIdUseCase.execute(input.id);
    this.logger.debug(`completed found=${Boolean(session)}`);
    return session ? toBrowseSessionResponse(session) : null;
  }

  @Mutation({ input: CreateBrowseSessionSchema, output: BrowseSessionResponseSchema })
  async createBrowseSession(@Input() input: CreateBrowseSessionDto) {
    this.logger.debug(`input=${JSON.stringify({ name: input.name, scope: input.scope })}`);
    const session = await this.createBrowseSessionUseCase.execute(input);
    this.logger.debug(`completed id=${session.id}`);
    return toBrowseSessionResponse(session);
  }

  @Mutation({ input: UpdateBrowseSessionSchema, output: BrowseSessionResponseSchema.nullable() })
  async updateBrowseSession(@Input() input: UpdateBrowseSessionDto) {
    this.logger.debug(`input=${JSON.stringify({ id: input.id })}`);
    const session = await this.updateBrowseSessionUseCase.execute(input);
    this.logger.debug(`completed found=${Boolean(session)}`);
    return session ? toBrowseSessionResponse(session) : null;
  }

  @Mutation({ input: QueryBrowseSessionByIdSchema, output: BrowseSessionResponseSchema.nullable() })
  async stopBrowseSession(@Input() input: { id: string }) {
    this.logger.debug(`input=${JSON.stringify(input)}`);
    const session = await this.queryBrowseSessionByIdUseCase.execute(input.id);
    if (!session) return null;
    await this.browseCliAdapter.stop(session);
    const updated = await this.updateBrowseSessionUseCase.execute({ id: session.id, status: 'stopped' });
    this.logger.debug(`completed found=${Boolean(updated)}`);
    return updated ? toBrowseSessionResponse(updated) : null;
  }

  @Mutation({ input: OpenBrowseLoginWindowSchema, output: BrowseSessionResponseSchema.nullable() })
  async openBrowseLoginWindow(@Input() input: OpenBrowseLoginWindowDto) {
    this.logger.debug(`input=${JSON.stringify({ id: input.id, url: input.url })}`);
    const session = await this.queryBrowseSessionByIdUseCase.execute(input.id);
    if (!session) return null;
    await this.browseCliAdapter.open(session, input.url, { headed: true, wait: input.wait ?? 'domcontentloaded', timeoutMs: 45_000 });
    const updated = await this.updateBrowseSessionUseCase.execute({
      id: session.id,
      status: 'active',
      headless: true,
      lastUrl: input.url,
      lastUsedAt: new Date(),
    });
    this.logger.debug(`completed found=${Boolean(updated)}`);
    return updated ? toBrowseSessionResponse(updated) : null;
  }

  @Mutation({ input: TestBrowseSessionSchema, output: BrowseSessionTestResponseSchema })
  async testBrowseSession(@Input() input: TestBrowseSessionDto) {
    this.logger.debug(`input=${JSON.stringify({ id: input.id, url: input.url, includeScreenshot: input.includeScreenshot })}`);
    const session = await this.queryBrowseSessionByIdUseCase.execute(input.id);
    if (!session) return { ok: false, url: null, title: null, snapshot: null, screenshot: null, error: 'Browse session not found' };
    try {
      if (input.url) {
        await this.browseCliAdapter.open(session, input.url, { wait: 'domcontentloaded', timeoutMs: 30_000 });
      }
      const [url, title, snapshot] = await Promise.all([
        this.browseCliAdapter.get(session, 'url'),
        this.browseCliAdapter.get(session, 'title'),
        this.browseCliAdapter.snapshot(session, { compact: true, maxDepth: 4 }),
      ]);
      const screenshot = input.includeScreenshot ? await this.browseCliAdapter.screenshot(session, { fullPage: false, timeoutMs: 30_000 }) : null;
      await this.updateBrowseSessionUseCase.execute({
        id: session.id,
        status: 'active',
        lastUrl: url.stdout.trim() || input.url || session.lastUrl,
        lastUsedAt: new Date(),
        lastSnapshotAt: new Date(),
        ...(screenshot ? { lastScreenshotAt: new Date() } : {}),
        metadata: {
          ...(session.metadata ?? {}),
          lastTitle: title.stdout.trim() || null,
          lastSnapshot: snapshot.stdout.slice(0, 100_000),
          lastScreenshotPath: screenshot?.path ?? session.metadata?.lastScreenshotPath ?? null,
          refreshError: null,
        },
      });
      this.logger.info('completed ok=true');
      return {
        ok: true,
        url: url.stdout.trim() || null,
        title: title.stdout.trim() || null,
        snapshot: snapshot.stdout,
        screenshot: screenshot ? { mimeType: screenshot.mimeType, data: screenshot.data } : null,
        error: null,
      };
    } catch (error) {
      const message = error instanceof Error && error.message.trim() ? error.message : String(error);
      await this.updateBrowseSessionUseCase.execute({ id: session.id, status: 'error', metadata: { ...(session.metadata ?? {}), refreshError: message } });
      this.logger.debug(`completed ok=false error=${message}`);
      return { ok: false, url: null, title: null, snapshot: null, screenshot: null, error: message };
    }
  }
}
