import { z } from 'zod';

export class GitStatusResponseDto {
  static CurrentBranchResponse = z.object({
    branch: z.string(),
    detached: z.boolean(),
  });

  static StatusEntryResponse = z.object({
    path: z.string(),
    indexStatus: z.string(),
    workStatus: z.string(),
    staged: z.boolean(),
    unstaged: z.boolean(),
  });

  static StatusResponse = z.object({
    branch: z.string(),
    entries: z.array(GitStatusResponseDto.StatusEntryResponse),
  });

  static StageResponse = z.object({ success: z.boolean() });
  static UnstageResponse = z.object({ success: z.boolean() });
}
