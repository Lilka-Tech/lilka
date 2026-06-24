import { z } from 'zod';

export const KnowledgeBaseResponseSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string(),
});

export const KnowledgeDocumentResponseSchema = z.object({
  id: z.string().uuid(),
  knowledgeBaseId: z.string().uuid(),
  title: z.string(),
  sourceType: z.string(),
  sourceUri: z.string(),
});

export const CreateKnowledgeBaseInput = z.object({
  name: z.string().min(1),
  description: z.string(),
});

export const QueryKnowledgeBaseByIdInput = z.object({
  id: z.string().uuid(),
});

export const AddDocumentInput = z.object({
  knowledgeBaseId: z.string().uuid(),
  title: z.string(),
  sourceType: z.enum(['file', 'url', 'text']),
  sourceUri: z.string(),
  content: z.string().optional(),
});

export const QueryDocumentsInput = z.object({
  knowledgeBaseId: z.string().uuid(),
});

export const SearchKnowledgeInput = z.object({
  knowledgeBaseIds: z.array(z.string().uuid()),
  query: z.string(),
  limit: z.number().optional(),
});

export const SearchKnowledgeResponseSchema = z.object({
  content: z.string(),
});
