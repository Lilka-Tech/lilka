import { z } from 'zod';

export const CreateTerminalInput = z.object({
  cols: z.number().int().min(1).default(80),
  rows: z.number().int().min(1).default(24),
  cwd: z.string(),
});

export const TerminalSessionOutput = z.object({
  id: z.string().uuid(),
  pid: z.number(),
  cols: z.number(),
  rows: z.number(),
  cwd: z.string(),
  createdAt: z.date(),
});

export const TerminalWriteInput = z.object({
  sessionId: z.string().uuid(),
  data: z.string(),
});

export const TerminalResizeInput = z.object({
  sessionId: z.string().uuid(),
  cols: z.number().int().min(1),
  rows: z.number().int().min(1),
});

export const TerminalDestroyInput = z.string().uuid();

export const TerminalDataOutput = z.object({
  sessionId: z.string(),
  data: z.string(),
});

export const TerminalSubscribeInput = z.string().uuid();
