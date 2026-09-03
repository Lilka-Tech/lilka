import { z } from 'zod';
import { createEntitySchemas } from '@/server/shared/zod/entity-zod';
import { LspEntity } from '../../domain/entities/lsp.entity';

export const LspSchemas = createEntitySchemas(LspEntity);

export const SubscribeLspSchema = LspSchemas.full.pick({ rootPath: true }).extend({
  rootPath: z.string().min(1),
  languageId: z.string().min(1),
  message: z.unknown().optional(),
});

export const LspMessageResponseSchema = LspSchemas.full.pick({ languageId: true, payload: true });
