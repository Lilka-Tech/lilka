import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { KnowledgeSourceType } from '@/server/shared/enums/knowledge-labs/knowledge-source-type.enum';
import type { UUID } from '@/server/shared/types/uuid';
import { AddKnowledgeSourceUseCase } from './add-knowledge-source.use-case';
import { ProcessKnowledgeSourceUseCase } from './process-knowledge-source.use-case';

@Injectable()
export class IncorporateDerivedKnowledgeUseCase {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly addSource: AddKnowledgeSourceUseCase,
    private readonly processSource: ProcessKnowledgeSourceUseCase,
  ) {}

  async execute(input: { kind: 'note' | 'artifact'; id: UUID; createdBy?: string }): Promise<{ sourceId: UUID; reused: boolean }> {
    const table = input.kind === 'note' ? 'knowledge_note_entity' : 'knowledge_artifact_entity';
    const rows = (await this.dataSource.query(`SELECT id, labId, title, content FROM ${table} WHERE id = ?`, [input.id])) as Array<{
      id: UUID;
      labId: UUID;
      title: string;
      content: string;
    }>;
    const item = rows[0];
    if (!item) throw new NotFoundException(`${input.kind} ${input.id} not found`);
    const existing = (await this.dataSource.query(
      `SELECT id FROM knowledge_source_entity WHERE labId = ? AND json_extract(metadata, '$.derivedKind') = ? AND json_extract(metadata, '$.derivedId') = ? ORDER BY createdAt DESC LIMIT 1`,
      [item.labId, input.kind, item.id],
    )) as Array<{ id: UUID }>;
    if (existing[0]) return { sourceId: existing[0].id, reused: true };
    const source = await this.addSource.execute({
      labId: item.labId,
      sourceType: KnowledgeSourceType.TEXT,
      name: item.title,
      content: item.content,
      metadata: { derivedKind: input.kind, derivedId: item.id, createdBy: input.createdBy ?? 'user' },
    });
    await this.processSource.execute(source.id);
    return { sourceId: source.id, reused: false };
  }
}
