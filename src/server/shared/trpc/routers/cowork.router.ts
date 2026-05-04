import { t, publicProcedure } from "../trpc-instance";
import { ListFolderEnrichedInput, DiffFilesInput, SubscribeFolderChangesInput } from "@/server/lilka/cowork/domain/dtos/cowork.dto";
import { CoworkResponseDto } from "@/server/lilka/cowork/inbound/response-dtos/cowork.response-dto";

export const coworkRouter = t.router({
  listFolderEnriched: publicProcedure
    .input(ListFolderEnrichedInput)
    .output(CoworkResponseDto.ListFolderEnrichedResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  diffFiles: publicProcedure
    .input(DiffFilesInput)
    .output(CoworkResponseDto.DiffFilesResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  subscribeFolderChanges: publicProcedure
    .input(SubscribeFolderChangesInput)
    .output(CoworkResponseDto.FolderChangeEvent)
    .subscription(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
