import { z } from 'zod';

export const StartLspSessionInput = z.object({
  rootPath: z.string(),
  languageId: z.string().optional(),
});

export const LspSendInput = z.object({
  sessionId: z.string(),
  message: z.unknown(),
});

export const LspDestroyInput = z.string();

export const LspSubscribeInput = z.string();

export const LspSessionOutput = z.object({
  sessionId: z.string(),
  pid: z.number(),
  rootPath: z.string(),
  languageId: z.string(),
  createdAt: z.date(),
});

export const LspMessageOutput = z.object({
  sessionId: z.string(),
  payload: z.unknown(),
});
