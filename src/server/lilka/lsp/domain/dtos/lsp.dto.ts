import { z } from 'zod';

export const LspSessionSchema = z.object({
  id: z.string(),
  pid: z.number(),
  rootUri: z.string(),
  languageId: z.string(),
  createdAt: z.date(),
});
export type LspSession = z.infer<typeof LspSessionSchema>;

export const LspMessageSchema = z.object({
  sessionId: z.string(),
  payload: z.unknown(),
});
export type LspMessage = z.infer<typeof LspMessageSchema>;
