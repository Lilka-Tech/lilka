import { Injectable } from '@nestjs/common';
import { Router, Query, Mutation } from 'nestjs-trpc';
import { z } from 'zod';
import {
  KnowledgeBaseResponseSchema,
  CreateKnowledgeBaseInput,
  QueryKnowledgeBaseByIdInput,
  KnowledgeDocumentResponseSchema,
  AddDocumentInput,
  QueryDocumentsInput,
  SearchKnowledgeInput,
  SearchKnowledgeResponseSchema,
} from '../dtos/knowledge.dto';
import { KnowledgeContract } from '../../domain/contracts/knowledge.contract';

@Injectable()
@Router({ alias: 'knowledgeRouter' })
export class KnowledgeRouter {
  constructor(private readonly knowledgeService: KnowledgeContract) {}

  @Query({ output: z.array(KnowledgeBaseResponseSchema) })
  async queryKnowledgeBases() {
    // Mock implementation for UI development
    return [];
  }

  @Query({ input: QueryKnowledgeBaseByIdInput, output: KnowledgeBaseResponseSchema.nullable() })
  async queryKnowledgeBaseById(input: { id: string }) {
    return null;
  }

  @Mutation({ input: CreateKnowledgeBaseInput, output: KnowledgeBaseResponseSchema })
  async createKnowledgeBase(input: { name: string; description: string }) {
    return { id: 'mock-id', name: input.name, description: input.description };
  }

  @Query({ input: QueryDocumentsInput, output: z.array(KnowledgeDocumentResponseSchema) })
  async queryDocuments(input: { knowledgeBaseId: string }) {
    return [];
  }

  @Mutation({ input: AddDocumentInput, output: KnowledgeDocumentResponseSchema })
  async addDocument(input: any) {
    return {
      id: 'mock-doc-id',
      knowledgeBaseId: input.knowledgeBaseId,
      title: input.title,
      sourceType: input.sourceType,
      sourceUri: input.sourceUri,
    };
  }

  @Query({ input: SearchKnowledgeInput, output: z.array(SearchKnowledgeResponseSchema) })
  async searchKnowledge(input: { knowledgeBaseIds: string[]; query: string; limit?: number }) {
    // Use the actual service for search
    return this.knowledgeService.retrieveKnowledge(input.knowledgeBaseIds as any, input.query, input.limit);
  }
}
