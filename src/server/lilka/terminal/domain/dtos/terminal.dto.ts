import { z } from 'zod';

export class TerminalDtoHelper {
  static CreateTerminalInput = z.object({
    cols: z.number().int().min(1).default(80),
    rows: z.number().int().min(1).default(24),
    cwd: z.string(),
  });

  static TerminalWriteInput = z.object({
    sessionId: z.string().uuid(),
    data: z.string(),
  });

  static TerminalResizeInput = z.object({
    sessionId: z.string().uuid(),
    cols: z.number().int().min(1),
    rows: z.number().int().min(1),
  });

  static TerminalDestroyInput = z.object({ sessionId: z.string().uuid() });
  static TerminalSubscribeInput = z.object({ sessionId: z.string().uuid() });
}

export type CreateTerminalInput = z.infer<typeof TerminalDtoHelper.CreateTerminalInput>;
export type TerminalWriteInput = z.infer<typeof TerminalDtoHelper.TerminalWriteInput>;
export type TerminalResizeInput = z.infer<typeof TerminalDtoHelper.TerminalResizeInput>;
export type TerminalDestroyInput = z.infer<typeof TerminalDtoHelper.TerminalDestroyInput>;
export type TerminalSubscribeInput = z.infer<typeof TerminalDtoHelper.TerminalSubscribeInput>;

export const CreateTerminalInput = TerminalDtoHelper.CreateTerminalInput;
export const TerminalDestroyInput = TerminalDtoHelper.TerminalDestroyInput;
export const TerminalResizeInput = TerminalDtoHelper.TerminalResizeInput;
export const TerminalSubscribeInput = TerminalDtoHelper.TerminalSubscribeInput;
export const TerminalWriteInput = TerminalDtoHelper.TerminalWriteInput;

export const TerminalSessionSchema = z.object({
  id: z.string(),
  pid: z.number(),
  cols: z.number(),
  rows: z.number(),
  cwd: z.string(),
  createdAt: z.date(),
});
export type TerminalSession = z.infer<typeof TerminalSessionSchema>;

export const TerminalOutputSchema = z.object({
  sessionId: z.string(),
  data: z.string(),
});
export type TerminalOutput = z.infer<typeof TerminalOutputSchema>;

export const TerminalResizeSchema = z.object({
  cols: z.number(),
  rows: z.number(),
});
export type TerminalResize = z.infer<typeof TerminalResizeSchema>;
