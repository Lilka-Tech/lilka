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

// tRPC re-exports
export const CreateTerminalInput = TerminalDtoHelper.CreateTerminalInput;
export const TerminalDestroyInput = TerminalDtoHelper.TerminalDestroyInput;
export const TerminalResizeInput = TerminalDtoHelper.TerminalResizeInput;
export const TerminalSubscribeInput = TerminalDtoHelper.TerminalSubscribeInput;
export const TerminalWriteInput = TerminalDtoHelper.TerminalWriteInput;

// Backward-compat re-exports from response DTOs
import { TerminalResponseDto } from '../../inbound/response-dtos/terminal.response-dto';
export const TerminalSessionOutput = TerminalResponseDto.TerminalSessionResponse;
export const TerminalDataOutput = TerminalResponseDto.TerminalDataResponse;
