import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { type DeepPartial, Repository } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { ConversationCompactionEntity } from '../entities/conversation-compaction.entity';

export abstract class ConversationCompactionRepository {
  abstract findActiveByConversationId(conversationId: UUID): Promise<ConversationCompactionEntity | null>;
  abstract upsertActive(data: DeepPartial<ConversationCompactionEntity> & { conversationId: UUID; summary: string }): Promise<ConversationCompactionEntity>;
}
