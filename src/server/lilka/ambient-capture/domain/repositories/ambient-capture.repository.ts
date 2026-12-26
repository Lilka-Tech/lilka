import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, type Repository } from 'typeorm';
import { AnnotatedCaptureEntity } from '../entities/annotated-capture.entity';
import { DictationHistoryEntity } from '../entities/dictation-history.entity';

@Injectable()
export class AmbientCaptureRepository {
  constructor(
    @InjectRepository(DictationHistoryEntity)
    private readonly dictations: Repository<DictationHistoryEntity>,
    @InjectRepository(AnnotatedCaptureEntity)
    private readonly captures: Repository<AnnotatedCaptureEntity>,
  ) {}

  saveDictation(data: Partial<DictationHistoryEntity>): Promise<DictationHistoryEntity> {
    return this.dictations.save(this.dictations.create(data));
  }

  listDictations(limit = 50): Promise<DictationHistoryEntity[]> {
    return this.dictations.find({
      order: { createdAt: 'DESC' },
      take: Math.min(Math.max(limit, 1), 200),
    });
  }

  findLatestDictation(): Promise<DictationHistoryEntity | null> {
    return this.dictations.findOne({
      where: {},
      order: { createdAt: 'DESC' },
    });
  }

  async deleteDictation(id: string): Promise<boolean> {
    const res = await this.dictations.delete({ id });
    return (res.affected ?? 0) > 0;
  }

  async deleteExpiredDictations(cutoff: Date): Promise<number> {
    const res = await this.dictations.delete({ createdAt: LessThan(cutoff) });
    return res.affected ?? 0;
  }

  saveCapture(data: Partial<AnnotatedCaptureEntity>): Promise<AnnotatedCaptureEntity> {
    return this.captures.save(this.captures.create(data));
  }

  listCaptures(limit = 50): Promise<AnnotatedCaptureEntity[]> {
    return this.captures.find({
      order: { createdAt: 'DESC' },
      take: Math.min(Math.max(limit, 1), 200),
    });
  }

  findCaptureById(id: string): Promise<AnnotatedCaptureEntity | null> {
    return this.captures.findOneBy({ id });
  }

  findLatestCapture(): Promise<AnnotatedCaptureEntity | null> {
    return this.captures.findOne({ where: {}, order: { createdAt: 'DESC' } });
  }

  async deleteCapture(id: string): Promise<boolean> {
    const res = await this.captures.delete({ id });
    return (res.affected ?? 0) > 0;
  }

  findExpiredCaptures(cutoff: Date): Promise<AnnotatedCaptureEntity[]> {
    return this.captures.find({
      where: { createdAt: LessThan(cutoff), hasVideo: true },
    });
  }

  async listHandoffSessionsForSearch(limit = 100): Promise<
    Array<{
      id: string;
      title?: string;
      topologyId?: string;
      transcriptSummary?: string;
      startedAt?: string;
    }>
  > {
    const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 200);
    try {
      return (await this.captures.manager.query(
        'SELECT id, title, topologyId, transcriptSummary, startedAt FROM handoff_session_entity ORDER BY startedAt DESC LIMIT ?',
        [safeLimit],
      )) as Array<{
        id: string;
        title?: string;
        topologyId?: string;
        transcriptSummary?: string;
        startedAt?: string;
      }>;
    } catch {
      return [];
    }
  }
}
