import { t, publicProcedure } from "../trpc-instance";
import { ListDirectoryInput, ReadFileInput, ReadFileBinaryInput, FileStatInput, WriteFileInput, DeleteFileInput, DeleteDirectoryInput, CreateDirectoryInput, MoveFileInput, CopyPathInput, SearchFilesInput, SubscribeWorkspaceChangesInput } from "@/server/lilka/filesystem/domain/dtos/filesystem.dto";
import { FilesystemResponseDto } from "@/server/lilka/filesystem/inbound/response-dtos/filesystem.response-dto";

export const filesystemRouter = t.router({
  listDirectory: publicProcedure
    .input(ListDirectoryInput)
    .output(FilesystemResponseDto.ListDirectoryResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  readFile: publicProcedure
    .input(ReadFileInput)
    .output(FilesystemResponseDto.ReadFileResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  readFileBinary: publicProcedure
    .input(ReadFileBinaryInput)
    .output(FilesystemResponseDto.ReadFileBinaryResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  getFileStat: publicProcedure
    .input(FileStatInput)
    .output(FilesystemResponseDto.FileStatResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  writeFile: publicProcedure
    .input(WriteFileInput)
    .output(FilesystemResponseDto.WriteFileResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteFile: publicProcedure
    .input(DeleteFileInput)
    .output(FilesystemResponseDto.DeleteFileResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  deleteDirectory: publicProcedure
    .input(DeleteDirectoryInput)
    .output(FilesystemResponseDto.DeleteDirectoryResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  createDirectory: publicProcedure
    .input(CreateDirectoryInput)
    .output(FilesystemResponseDto.CreateDirectoryResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  moveFile: publicProcedure
    .input(MoveFileInput)
    .output(FilesystemResponseDto.MoveFileResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  copyPath: publicProcedure
    .input(CopyPathInput)
    .output(FilesystemResponseDto.CopyPathResponse)
    .mutation(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  searchFiles: publicProcedure
    .input(SearchFilesInput)
    .output(FilesystemResponseDto.SearchFilesResponse)
    .query(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any),
  subscribeWorkspaceChanges: publicProcedure
    .input(SubscribeWorkspaceChangesInput)
    .output(FilesystemResponseDto.WorkspaceChangeEventResponse)
    .subscription(async () => "PLACEHOLDER_DO_NOT_REMOVE" as any)
});
