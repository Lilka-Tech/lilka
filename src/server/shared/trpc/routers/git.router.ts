import { t, publicProcedure } from "../trpc-instance";
import { CurrentBranchInput, StatusInput, StageFileInput, UnstageFileInput } from "@/server/lilka/git-status/domain/dtos/git-status.dto";
import { GitStatusResponseDto } from "@/server/lilka/git-status/inbound/response-dtos/git-status.response-dto";

export const gitRouter = t.router({
  currentBranch: publicProcedure
    .input(CurrentBranchInput)
    .output(GitStatusResponseDto.CurrentBranchResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  status: publicProcedure
    .input(StatusInput)
    .output(GitStatusResponseDto.StatusResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  stageFile: publicProcedure
    .input(StageFileInput)
    .output(GitStatusResponseDto.StageResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  unstageFile: publicProcedure
    .input(UnstageFileInput)
    .output(GitStatusResponseDto.UnstageResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
