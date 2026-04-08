import { z } from 'zod';

export const StartLspSessionInput = z.object({
  rootPath: z.string(),
  languageId: z.string().optional(),
});

export const LspSessionOutput = z.object({
  id: z.string().uuid(),
  pid: z.number(),
  rootUri: z.string(),
  languageId: z.string(),
  createdAt: z.date(),
});

export const LspSendInput = z.object({
  sessionId: z.string().uuid(),
  message: z.unknown(),
});

export const LspDestroyInput = z.string().uuid();

export const LspMessageOutput = z.object({
  sessionId: z.string(),
  payload: z.unknown(),
});

export const LspSubscribeInput = z.string().uuid();
