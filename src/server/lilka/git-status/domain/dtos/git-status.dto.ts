import { z } from 'zod';

export class GitStatusDtoHelper {
  static CurrentBranchInput = z.object({ cwd: z.string() });
  static StatusInput = z.object({ cwd: z.string() });
  static StageFileInput = z.object({ cwd: z.string(), path: z.string() });
  static UnstageFileInput = z.object({ cwd: z.string(), path: z.string() });
}

export type CurrentBranchInput = z.infer<typeof GitStatusDtoHelper.CurrentBranchInput>;
export type StatusInput = z.infer<typeof GitStatusDtoHelper.StatusInput>;
export type StageFileInput = z.infer<typeof GitStatusDtoHelper.StageFileInput>;
export type UnstageFileInput = z.infer<typeof GitStatusDtoHelper.UnstageFileInput>;

export const CurrentBranchInput = GitStatusDtoHelper.CurrentBranchInput;
export const StatusInput = GitStatusDtoHelper.StatusInput;
export const StageFileInput = GitStatusDtoHelper.StageFileInput;
export const UnstageFileInput = GitStatusDtoHelper.UnstageFileInput;
