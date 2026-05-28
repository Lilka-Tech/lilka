import { z } from 'zod';

export const CreateTerminalInput = z.object({
  cols: z.number().int().min(1).default(80),
  rows: z.number().int().min(1).default(24),
  cwd: z.string(),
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

export const TerminalDestroyInput = z.object({ sessionId: z.string().uuid() });
export const TerminalSubscribeInput = z.object({ sessionId: z.string().uuid() });

export const TerminalSessionResponseSchema = z.object({
  id: z.string().uuid(),
  pid: z.number(),
  cols: z.number(),
  rows: z.number(),
  cwd: z.string(),
  createdAt: z.date(),
});

export const TerminalSessionListResponseSchema = TerminalSessionResponseSchema.array();
export const TerminalDataResponseSchema = z.object({
  sessionId: z.string(),
  data: z.string(),
});
export const TerminalSuccessResponseSchema = z.object({ success: z.boolean() });

export type CreateTerminalInput = z.infer<typeof CreateTerminalInput>;
export type TerminalWriteInput = z.infer<typeof TerminalWriteInput>;
export type TerminalResizeInput = z.infer<typeof TerminalResizeInput>;
export type TerminalDestroyInput = z.infer<typeof TerminalDestroyInput>;
export type TerminalSubscribeInput = z.infer<typeof TerminalSubscribeInput>;
