import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { UUID } from '@/server/shared/types/uuid';
import { KnowledgeNoteRepository } from '../repositories/knowledge-note.repository';

export interface UpdateKnowledgeNoteInput {
  title?: string;
  content?: string;
  status?: 'proposed' | 'accepted' | 'rejected';
  tags?: string[];
}

@Injectable()
export class UpdateKnowledgeNoteUseCase {
  constructor(
    @InjectPinoLogger(UpdateKnowledgeNoteUseCase.name)
    private readonly logger: PinoLogger,
    private readonly noteRepository: KnowledgeNoteRepository,
  ) {}

  async execute(id: UUID, input: UpdateKnowledgeNoteInput) {
    this.logger.info(`Updating note ${id}`);
    const note = await this.noteRepository.update(id, input);
    this.logger.info(`Note ${note.id} updated (status: ${note.status})`);
    return note;
  }
}
