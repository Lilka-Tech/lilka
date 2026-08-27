import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { ConversationWorkspaceSegmentEntity } from '../entities/conversation-workspace-segment.entity';

@Injectable()
export class ConversationWorkspaceSegmentRepository {
  constructor(@InjectRepository(ConversationWorkspaceSegmentEntity) private readonly repository: Repository<ConversationWorkspaceSegmentEntity>) {}
  list(conversationId: string) {
    return this.repository.find({ where: { conversationId }, order: { ordinal: 'ASC' } });
  }
  active(conversationId: string) {
    return this.repository.findOne({ where: { conversationId, endedAt: IsNull() }, order: { ordinal: 'DESC' } });
  }
  async open(input: Omit<Partial<ConversationWorkspaceSegmentEntity>, 'ordinal'> & { conversationId: string }) {
    const latest = await this.repository.findOne({ where: { conversationId: input.conversationId }, order: { ordinal: 'DESC' } });
    return this.repository.save(this.repository.create({ ...input, ordinal: (latest?.ordinal ?? 0) + 1 }));
  }
  async close(id: string) {
    await this.repository.update(id, { endedAt: new Date() });
  }
}
