import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, type Repository } from 'typeorm';
import { HandoffPlaybookEntity } from '../entities/handoff-playbook.entity';
import { HandoffSessionEntity } from '../entities/handoff-session.entity';

@Injectable()
export class HandoffRepository {
  constructor(
    @InjectRepository(HandoffSessionEntity)
    private readonly sessions: Repository<HandoffSessionEntity>,
    @InjectRepository(HandoffPlaybookEntity)
    private readonly playbooks: Repository<HandoffPlaybookEntity>,
  ) {}

  createSession(data: Partial<HandoffSessionEntity>): Promise<HandoffSessionEntity> {
    return this.sessions.save(this.sessions.create(data));
  }

  async updateSession(id: string, patch: Partial<HandoffSessionEntity>): Promise<HandoffSessionEntity | null> {
    const existing = await this.sessions.findOneBy({ id });
    if (!existing) return null;
    Object.assign(existing, patch);
    return this.sessions.save(existing);
  }

  findSessionById(id: string): Promise<HandoffSessionEntity | null> {
    return this.sessions.findOneBy({ id });
  }

  listSessions(limit = 50): Promise<HandoffSessionEntity[]> {
    return this.sessions.find({
      order: { startedAt: 'DESC' },
      take: Math.min(Math.max(limit, 1), 200),
    });
  }

  async deleteSession(id: string): Promise<boolean> {
    const result = await this.sessions.delete({ id });
    return (result.affected ?? 0) > 0;
  }

  async pruneExpiredSessions(retentionDays: number): Promise<number> {
    const safeDays = Math.max(1, Math.min(retentionDays, 365));
    const cutoff = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000);
    const result = await this.sessions.delete({ startedAt: LessThan(cutoff) });
    return result.affected ?? 0;
  }

  listPlaybooks(filter?: { bundleId?: string }): Promise<HandoffPlaybookEntity[]> {
    if (filter?.bundleId?.trim()) {
      return this.playbooks.find({
        where: { bundleId: filter.bundleId.trim() },
        order: { successCount: 'DESC', updatedAt: 'DESC' },
      });
    }
    return this.playbooks.find({
      order: { bundleId: 'ASC', successCount: 'DESC', updatedAt: 'DESC' },
    });
  }

  findPlaybookById(id: string): Promise<HandoffPlaybookEntity | null> {
    return this.playbooks.findOneBy({ id });
  }

  findPlaybookByBundleAndIntent(bundleId: string, intentTitle: string): Promise<HandoffPlaybookEntity | null> {
    return this.playbooks.findOne({
      where: { bundleId, intentTitle },
    });
  }

  savePlaybook(data: Partial<HandoffPlaybookEntity>): Promise<HandoffPlaybookEntity> {
    return this.playbooks.save(this.playbooks.create(data));
  }

  async updatePlaybook(id: string, patch: Partial<HandoffPlaybookEntity>): Promise<HandoffPlaybookEntity | null> {
    const existing = await this.playbooks.findOneBy({ id });
    if (!existing) return null;
    Object.assign(existing, patch);
    return this.playbooks.save(existing);
  }

  async deletePlaybook(id: string): Promise<boolean> {
    const result = await this.playbooks.delete({ id });
    return (result.affected ?? 0) > 0;
  }

  async incrementPlaybookSuccess(id: string): Promise<void> {
    const existing = await this.playbooks.findOneBy({ id });
    if (!existing) return;
    existing.successCount += 1;
    existing.lastUsedAt = new Date();
    await this.playbooks.save(existing);
  }

  countPlaybooks(): Promise<number> {
    return this.playbooks.count();
  }
}
