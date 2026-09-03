import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type FindOptionsWhere, IsNull, LessThanOrEqual, Repository } from 'typeorm';
import { BrowseSessionEntity } from '../../domain/entities/browse-session.entity';
import { BrowseSessionRepository } from '../../domain/repositories/browse-session.repository';
import type { BrowseSessionQuery, CreateBrowseSessionInput, UpdateBrowseSessionInput } from '../../domain/types/browse-session.types';

@Injectable()
export class BrowseSessionRepositoryAdapter implements BrowseSessionRepository {
  constructor(
    @InjectPinoLogger(BrowseSessionRepository.name)
    private readonly logger: PinoLogger,
    @InjectRepository(BrowseSessionEntity)
    private readonly repo: Repository<BrowseSessionEntity>,
  ) {}

  async findAll(query?: BrowseSessionQuery): Promise<BrowseSessionEntity[]> {
    this.logger.debug(`input=${JSON.stringify(query ?? {})}`);
    const result = await this.repo.find({ where: this.toWhere(query), order: { updatedAt: 'DESC' } });
    this.logger.debug(`completed count=${result.length}`);
    return result;
  }

  async findById(id: string): Promise<BrowseSessionEntity | null> {
    this.logger.debug(`input=${id}`);
    const result = await this.repo.findOne({ where: { id } });
    this.logger.debug(`completed found=${Boolean(result)}`);
    return result;
  }

  async findDefault(query: BrowseSessionQuery): Promise<BrowseSessionEntity | null> {
    this.logger.debug(`input=${JSON.stringify(query)}`);
    const where = this.toWhere(query);
    where.defaultForScope = true;
    const result = await this.repo.findOne({ where, order: { updatedAt: 'DESC' } });
    this.logger.debug(`completed found=${Boolean(result)}`);
    return result;
  }

  async findRefreshable(now: Date): Promise<BrowseSessionEntity[]> {
    this.logger.debug(`input=${now.toISOString()}`);
    const result = await this.repo.find({
      where: [
        { refreshEnabled: true, status: 'active', lastRefreshAt: LessThanOrEqual(now) },
        { refreshEnabled: true, status: 'created', lastRefreshAt: LessThanOrEqual(now) },
        { refreshEnabled: true, status: 'active', lastRefreshAt: IsNull() },
        { refreshEnabled: true, status: 'created', lastRefreshAt: IsNull() },
      ],
      order: { updatedAt: 'ASC' },
    });
    this.logger.debug(`completed count=${result.length}`);
    return result.filter((session) => this.isDue(session, now));
  }

  async create(input: CreateBrowseSessionInput & { cliSessionName: string }): Promise<BrowseSessionEntity> {
    this.logger.debug(`input=${JSON.stringify({ name: input.name, scope: input.scope, target: input.target })}`);
    if (input.defaultForScope) await this.clearDefaultForScope(input);
    const entity = this.repo.create({
      name: input.name,
      cliSessionName: input.cliSessionName,
      scope: input.scope,
      projectId: input.scope === 'project' ? (input.projectId ?? null) : null,
      agencyId: input.scope === 'agency' ? (input.agencyId ?? null) : null,
      agentId: input.scope === 'agent' ? (input.agentId ?? null) : null,
      target: input.target ?? 'local',
      headless: input.headless ?? true,
      defaultForScope: input.defaultForScope ?? false,
      refreshEnabled: input.refreshEnabled ?? false,
      refreshIntervalMinutes: input.refreshIntervalMinutes ?? 30,
      refreshUrl: input.refreshUrl ?? null,
      metadata: {
        cdp: input.cdp ?? null,
        browserbaseContextId: input.browserbaseContextId ?? null,
      },
    });
    const result = await this.repo.save(entity);
    this.logger.debug(`completed id=${result.id}`);
    return result;
  }

  async update(input: UpdateBrowseSessionInput): Promise<BrowseSessionEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ id: input.id })}`);
    const { id, ...fields } = input;
    const current = input.defaultForScope ? await this.findById(id) : null;
    if (current) await this.clearDefaultForScope(current);
    const clean: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined) clean[key] = value;
    }
    if (Object.keys(clean).length > 0) await this.repo.update(id, clean);
    const result = await this.findById(id);
    this.logger.debug(`completed found=${Boolean(result)}`);
    return result;
  }

  async clearDefaultForScope(input: Pick<CreateBrowseSessionInput, 'scope' | 'projectId' | 'agencyId' | 'agentId'>): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ scope: input.scope, projectId: input.projectId, agencyId: input.agencyId, agentId: input.agentId })}`);
    const where = this.toWhere({
      scope: input.scope,
      projectId: input.scope === 'project' ? (input.projectId ?? null) : undefined,
      agencyId: input.scope === 'agency' ? (input.agencyId ?? null) : undefined,
      agentId: input.scope === 'agent' ? (input.agentId ?? null) : undefined,
    });
    await this.repo.update(where, { defaultForScope: false });
    this.logger.debug('completed');
  }

  private toWhere(query?: BrowseSessionQuery): FindOptionsWhere<BrowseSessionEntity> {
    const where: FindOptionsWhere<BrowseSessionEntity> = {};
    if (!query) return where;
    if (query.scope) where.scope = query.scope;
    if (query.projectId !== undefined) where.projectId = query.projectId === null ? IsNull() : query.projectId;
    if (query.agencyId !== undefined) where.agencyId = query.agencyId === null ? IsNull() : query.agencyId;
    if (query.agentId !== undefined) where.agentId = query.agentId === null ? IsNull() : query.agentId;
    if (query.status) where.status = query.status;
    return where;
  }

  private isDue(session: BrowseSessionEntity, now: Date): boolean {
    if (!session.lastRefreshAt) return true;
    const intervalMs = Math.max(session.refreshIntervalMinutes, 1) * 60 * 1000;
    return now.getTime() - session.lastRefreshAt.getTime() >= intervalMs;
  }
}
