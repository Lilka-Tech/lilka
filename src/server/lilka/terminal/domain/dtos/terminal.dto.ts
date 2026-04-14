import { z } from 'zod';

export class TerminalDtoHelper {
  static CreateTerminalInput = z.object({
    cols: z.number().int().min(1).default(80),
    rows: z.number().int().min(1).default(24),
    cwd: z.string(),
  });

  static TerminalSessionOutput = z.object({
    id: z.string().uuid(),
    pid: z.number(),
    cols: z.number(),
    rows: z.number(),
    cwd: z.string(),
    createdAt: z.date(),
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

  static TerminalDestroyInput = z.string().uuid();

  static TerminalDataOutput = z.object({
    sessionId: z.string(),
    data: z.string(),
  });

  static TerminalSubscribeInput = z.string().uuid();
}

export type CreateTerminalInput = z.infer<typeof TerminalDtoHelper.CreateTerminalInput>;
export type TerminalSessionOutput = z.infer<typeof TerminalDtoHelper.TerminalSessionOutput>;
export type TerminalWriteInput = z.infer<typeof TerminalDtoHelper.TerminalWriteInput>;
export type TerminalResizeInput = z.infer<typeof TerminalDtoHelper.TerminalResizeInput>;
export type TerminalDestroyInput = z.infer<typeof TerminalDtoHelper.TerminalDestroyInput>;
export type TerminalDataOutput = z.infer<typeof TerminalDtoHelper.TerminalDataOutput>;
export type TerminalSubscribeInput = z.infer<typeof TerminalDtoHelper.TerminalSubscribeInput>;


// tRPC re-exports: expose Helper members as top-level consts
export const CreateTerminalInput = TerminalDtoHelper.CreateTerminalInput;
export const TerminalDataOutput = TerminalDtoHelper.TerminalDataOutput;
export const TerminalDestroyInput = TerminalDtoHelper.TerminalDestroyInput;
export const TerminalResizeInput = TerminalDtoHelper.TerminalResizeInput;
export const TerminalSessionOutput = TerminalDtoHelper.TerminalSessionOutput;
export const TerminalSubscribeInput = TerminalDtoHelper.TerminalSubscribeInput;
export const TerminalWriteInput = TerminalDtoHelper.TerminalWriteInput;
