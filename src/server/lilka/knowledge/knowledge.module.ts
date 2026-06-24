import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { KnowledgeBaseEntity } from './domain/entities/knowledge-base.entity';
import { KnowledgeDocumentEntity } from './domain/entities/knowledge-document.entity';
import { KnowledgeChunkEntity } from './domain/entities/knowledge-chunk.entity';
import { KnowledgeContract } from './domain/contracts/knowledge.contract';
import { KnowledgeService } from './domain/services/knowledge.service';
import { RetrieveKnowledgeUseCase } from './domain/use-cases/retrieve-knowledge.use-case';
import { KnowledgeBaseRepository } from './domain/repositories/knowledge-base.repository';
import { TypeOrmKnowledgeBaseRepository } from './outbound/adapters/typeorm-knowledge-base.repository';
import { KnowledgeDocumentRepository } from './domain/repositories/knowledge-document.repository';
import { TypeOrmKnowledgeDocumentRepository } from './outbound/adapters/typeorm-knowledge-document.repository';
import { KnowledgeChunkRepository } from './domain/repositories/knowledge-chunk.repository';
import { TypeOrmKnowledgeChunkRepository } from './outbound/adapters/typeorm-knowledge-chunk.repository';
import { EmbeddingService } from './domain/contracts/embedding-service.contract';
import { AiSdkEmbeddingAdapter } from './outbound/adapters/embedding.adapter';
import { KnowledgeRouter } from './inbound/routers/knowledge.router';

@Module({
  imports: [TypeOrmModule.forFeature([KnowledgeBaseEntity, KnowledgeDocumentEntity, KnowledgeChunkEntity])],
  providers: [
    RetrieveKnowledgeUseCase,
    {
      provide: KnowledgeContract,
      useClass: KnowledgeService,
    },
    {
      provide: KnowledgeBaseRepository,
      useClass: TypeOrmKnowledgeBaseRepository,
    },
    {
      provide: KnowledgeDocumentRepository,
      useClass: TypeOrmKnowledgeDocumentRepository,
    },
    {
      provide: KnowledgeChunkRepository,
      useClass: TypeOrmKnowledgeChunkRepository,
    },
    {
      provide: EmbeddingService,
      useClass: AiSdkEmbeddingAdapter,
    },
    KnowledgeRouter,
  ],
  exports: [KnowledgeContract],
})
export class KnowledgeModule {}
