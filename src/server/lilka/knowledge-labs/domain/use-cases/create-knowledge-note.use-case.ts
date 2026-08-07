import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeLabRepository } from '../repositories/knowledge-lab.repository';
import { KnowledgeNoteRepository } from '../repositories/knowledge-note.repository';

export interface CreateKnowledgeNoteInput {
  labId: UUID;
  title: string;
  content: string;
  proposedBy?: string | null;
  sourceIds?: UUID[];
  tags?: string[];
  metadata?: Record<string, unknown> | null;
}

@Injectable()
export class CreateKnowledgeNoteUseCase {
  constructor(
    @InjectPinoLogger(CreateKnowledgeNoteUseCase.name)
    private readonly logger: PinoLogger,
    private readonly noteRepository: KnowledgeNoteRepository,
    private readonly labRepository: KnowledgeLabRepository,
  ) {}

  async execute(input: CreateKnowledgeNoteInput) {
    await this.labRepository.findById(input.labId);
    this.logger.info(`Creating note "${input.title}" in lab ${input.labId}`);

    const note = await this.noteRepository.create({
      labId: input.labId,
      title: input.title,
      content: input.content,
      status: 'proposed',
      proposedBy: input.proposedBy ?? null,
      sourceIds: input.sourceIds ?? [],
      tags: input.tags ?? [],
      metadata: input.metadata ?? null,
    });

    this.logger.info(`Note ${note.id} created`);
    return note;
  }
}
