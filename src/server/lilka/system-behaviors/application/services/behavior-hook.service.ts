import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { resolveBehaviorHookSeed, restoreBehaviorHookBinding } from '@/server/shared/prompts/behavior-hook-defaults';
import {
  BEHAVIOR_HOOK_KEYS,
  type BehaviorHookBinding,
  BehaviorHookBindingSchema,
  type BehaviorHookKey,
  HookHandlerSchema,
  LifecycleHookEventSchema,
  NATIVE_HOOK_CATALOG,
} from '@/server/shared/types/lifecycle-hook';
import { BehaviorHookBindingEntity } from '../../domain/entities/behavior-hook-binding.entity';
import { BehaviorHookCronService } from './behavior-hook-cron.service';

@Injectable()
export class BehaviorHookService {
  constructor(
    @InjectRepository(BehaviorHookBindingEntity) private readonly repository: Repository<BehaviorHookBindingEntity>,
    @Optional() private readonly cronScheduler?: BehaviorHookCronService,
  ) {}

  async ensureNativeHooks(projectId: string): Promise<void> {
    for (const behaviorKey of BEHAVIOR_HOOK_KEYS) {
      for (const [index, native] of NATIVE_HOOK_CATALOG.entries()) {
        if (behaviorKey === 'session-context' && native.event !== 'SessionStart') continue;
        if (behaviorKey === 'turn-enrichment' && native.event !== 'UserPromptSubmit') continue;
        const existing = await this.repository.findOne({ where: { projectId, behaviorKey, nativeKey: native.nativeKey } });
        if (existing) continue;
        const seed = resolveBehaviorHookSeed({
          behaviorKey,
          nativeKey: native.nativeKey,
          event: native.event,
          kind: 'native',
        });
        await this.repository.save(
          this.repository.create({
            projectId,
            behaviorKey,
            event: native.event,
            kind: 'native',
            nativeKey: native.nativeKey,
            name: native.name,
            description: native.description,
            enabled: seed.enabled,
            matcher: null,
            handlers: seed.handlers,
            cronExpression: seed.cronExpression,
            timezone: seed.timezone,
            sortOrder: index,
          }),
        );
      }
    }
  }

  async list(projectId: string, behaviorKey: BehaviorHookKey): Promise<BehaviorHookBinding[]> {
    await this.ensureNativeHooks(projectId);
    const rows = await this.repository.find({
      where: { projectId, behaviorKey },
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    return rows.map((row) => this.toDto(row));
  }

  async update(input: {
    id: string;
    projectId: string;
    behaviorKey: BehaviorHookKey;
    enabled?: boolean;
    matcher?: string | null;
    handlers?: BehaviorHookBinding['handlers'];
    name?: string;
    description?: string;
    cronExpression?: string | null;
    timezone?: string | null;
  }): Promise<BehaviorHookBinding> {
    const row = await this.repository.findOne({ where: { id: input.id, projectId: input.projectId, behaviorKey: input.behaviorKey } });
    if (!row) throw new NotFoundException('HOOK_NOT_FOUND');
    if (row.nativeKey === 'lilka.computer-history-batch') {
      throw new BadRequestException('COMPUTER_HISTORY_HOOK_READ_ONLY');
    }
    if (input.enabled !== undefined) row.enabled = input.enabled;
    if (input.matcher !== undefined) row.matcher = input.matcher;
    if (input.handlers !== undefined) {
      row.handlers = input.handlers.map((handler) => HookHandlerSchema.parse(handler));
    }
    if (input.name !== undefined && row.kind === 'custom') row.name = input.name.trim();
    if (input.description !== undefined) row.description = input.description;
    if (input.cronExpression !== undefined) row.cronExpression = input.cronExpression;
    if (input.timezone !== undefined) row.timezone = input.timezone;
    const saved = await this.repository.save(row);
    this.cronScheduler?.syncBinding(saved);
    return this.toDto(saved);
  }

  async create(input: {
    projectId: string;
    behaviorKey: BehaviorHookKey;
    event: BehaviorHookBinding['event'];
    name: string;
    description?: string;
    matcher?: string | null;
    handlers: BehaviorHookBinding['handlers'];
    cronExpression?: string | null;
    timezone?: string | null;
  }): Promise<BehaviorHookBinding> {
    LifecycleHookEventSchema.parse(input.event);
    if (input.event === 'ComputerHistoryBatch') throw new BadRequestException('COMPUTER_HISTORY_HOOK_READ_ONLY');
    const maxSort = await this.repository
      .createQueryBuilder('hook')
      .select('MAX(hook.sortOrder)', 'max')
      .where('hook.projectId = :projectId AND hook.behaviorKey = :behaviorKey', { projectId: input.projectId, behaviorKey: input.behaviorKey })
      .getRawOne<{ max: number | null }>();
    const saved = await this.repository.save(
      this.repository.create({
        id: randomUUID(),
        projectId: input.projectId,
        behaviorKey: input.behaviorKey,
        event: input.event,
        kind: 'custom',
        nativeKey: null,
        name: input.name.trim(),
        description: input.description?.trim() ?? '',
        enabled: false,
        matcher: input.matcher ?? null,
        handlers: input.handlers.map((handler) => HookHandlerSchema.parse(handler)),
        cronExpression: input.cronExpression ?? null,
        timezone: input.timezone ?? null,
        sortOrder: (maxSort?.max ?? -1) + 1,
      }),
    );
    this.cronScheduler?.syncBinding(saved);
    return this.toDto(saved);
  }

  async delete(input: { id: string; projectId: string; behaviorKey: BehaviorHookKey }): Promise<void> {
    const row = await this.repository.findOne({ where: { id: input.id, projectId: input.projectId, behaviorKey: input.behaviorKey } });
    if (!row) throw new NotFoundException('HOOK_NOT_FOUND');
    if (row.kind === 'native') throw new BadRequestException('NATIVE_HOOK_CANNOT_DELETE');
    await this.repository.delete(row.id);
    this.cronScheduler?.unregister(row.id);
  }

  async findEnabled(projectId: string, behaviorKey: BehaviorHookKey, hookEvent: BehaviorHookBinding['event']): Promise<BehaviorHookBindingEntity[]> {
    await this.ensureNativeHooks(projectId);
    return this.repository.find({ where: { projectId, behaviorKey, event: hookEvent, enabled: true }, order: { sortOrder: 'ASC' } });
  }

  async restore(input: { id: string; projectId: string; behaviorKey: BehaviorHookKey }): Promise<BehaviorHookBinding> {
    const row = await this.repository.findOne({ where: { id: input.id, projectId: input.projectId, behaviorKey: input.behaviorKey } });
    if (!row) throw new NotFoundException('HOOK_NOT_FOUND');
    if (row.kind !== 'native' || !row.nativeKey) throw new BadRequestException('NATIVE_HOOK_RESTORE_ONLY');
    const seed = restoreBehaviorHookBinding({
      behaviorKey: row.behaviorKey,
      nativeKey: row.nativeKey,
      event: row.event,
      kind: row.kind,
    });
    row.handlers = seed.handlers;
    row.enabled = seed.enabled ?? row.enabled;
    row.matcher = seed.matcher ?? null;
    if (seed.cronExpression) row.cronExpression = seed.cronExpression;
    if (seed.timezone) row.timezone = seed.timezone;
    const saved = await this.repository.save(row);
    this.cronScheduler?.syncBinding(saved);
    return this.toDto(saved);
  }

  private toDto(row: BehaviorHookBindingEntity): BehaviorHookBinding {
    return BehaviorHookBindingSchema.parse({
      id: row.id,
      projectId: row.projectId,
      behaviorKey: row.behaviorKey,
      event: row.event,
      kind: row.kind,
      nativeKey: row.nativeKey ?? null,
      name: row.name,
      description: row.description,
      enabled: row.enabled,
      matcher: row.matcher ?? null,
      handlers: row.handlers ?? [],
      cronExpression: row.cronExpression ?? null,
      timezone: row.timezone ?? null,
      sortOrder: row.sortOrder,
    });
  }
}
