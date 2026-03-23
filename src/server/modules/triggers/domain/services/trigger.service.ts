import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as chokidar from 'chokidar';
import type { Repository } from 'typeorm';
import type { CreateTriggerInput, UpdateTriggerInput } from '../../inbound/dtos/trigger.dtos';
import { TriggerEntity } from '../entities/trigger.entity';

@Injectable()
export class TriggerService implements OnApplicationBootstrap {
  private watchers: Map<string, chokidar.FSWatcher> = new Map();

  constructor(
    @InjectRepository(TriggerEntity)
    private readonly triggerRepository: Repository<TriggerEntity>,
  ) {}

  async onApplicationBootstrap() {
    await this.initializeWatchers();
  }

  async initializeWatchers(): Promise<void> {
    const activeTriggers = await this.triggerRepository.find({
      where: { isActive: true },
    });
    for (const trigger of activeTriggers) {
      this.startWatching(trigger);
    }
  }

  async queryTriggers(
    options: { limit?: number; offset?: number } = {},
  ): Promise<{ data: TriggerEntity[]; total: number }> {
    const { limit = 50, offset = 0 } = options;
    const [data, total] = await this.triggerRepository.findAndCount({
      take: limit,
      skip: offset,
    });
    return { data, total };
  }

  async queryTriggerById(id: string): Promise<TriggerEntity | null> {
    return this.triggerRepository.findOne({ where: { id } });
  }

  async createTrigger(data: CreateTriggerInput): Promise<TriggerEntity> {
    const trigger = this.triggerRepository.create(data);
    const saved = await this.triggerRepository.save(trigger);
    if (saved.isActive) {
      this.startWatching(saved);
    }
    return saved;
  }

  async updateTrigger(data: UpdateTriggerInput): Promise<TriggerEntity | null> {
    const trigger = await this.triggerRepository.findOne({ where: { id: data.id } });
    if (!trigger) return null;
    Object.assign(trigger, data);
    const updated = await this.triggerRepository.save(trigger);
    this.stopWatching(updated);
    if (updated.isActive) {
      this.startWatching(updated);
    }
    return updated;
  }

  async deleteTrigger(id: string): Promise<TriggerEntity | null> {
    const trigger = await this.triggerRepository.findOne({ where: { id } });
    if (!trigger) return null;
    this.stopWatching(trigger);
    await this.triggerRepository.remove(trigger);
    return trigger;
  }

  private startWatching(trigger: TriggerEntity): void {
    if (this.watchers.has(trigger.id)) return;

    const watcher = chokidar.watch(trigger.folderPath, {
      ignored: /(^|[/\\])\../,
      persistent: true,
      ignoreInitial: true,
    });

    if (trigger.watchForAdditions) {
      watcher.on('add', (path) => this.handleFileEvent(trigger, path, 'add'));
    }
    if (trigger.watchForModifications) {
      watcher.on('change', (path) => this.handleFileEvent(trigger, path, 'change'));
    }

    this.watchers.set(trigger.id, watcher);
  }

  private handleFileEvent(trigger: TriggerEntity, filePath: string, event: 'add' | 'change'): void {
    if (trigger.filePattern && !new RegExp(trigger.filePattern).test(filePath)) return;
    this.triggerAgency(trigger.agencyId, filePath, event);
  }

  private triggerAgency(_agencyId: string, _filePath: string, _event: 'add' | 'change'): void {
    // TODO: Implement trigger agency
  }

  private stopWatching(trigger: TriggerEntity): void {
    const watcher = this.watchers.get(trigger.id);
    if (watcher) {
      watcher.close();
      this.watchers.delete(trigger.id);
    }
  }
}
