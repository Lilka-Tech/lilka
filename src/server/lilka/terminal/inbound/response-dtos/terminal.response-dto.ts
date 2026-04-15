import { z } from 'zod';

export class TerminalResponseDto {
  static TerminalSessionResponse = z.object({
    id: z.string().uuid(),
    pid: z.number(),
    cols: z.number(),
    rows: z.number(),
    cwd: z.string(),
    createdAt: z.date(),
  });

  static TerminalSessionListResponse = z.array(TerminalResponseDto.TerminalSessionResponse);

  static TerminalDataResponse = z.object({
    sessionId: z.string(),
    data: z.string(),
  });
}
