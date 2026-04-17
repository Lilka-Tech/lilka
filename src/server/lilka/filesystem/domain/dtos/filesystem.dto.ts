import { z } from 'zod';

export class FilesystemDtoHelper {
  static ListDirectoryInput = z.object({ path: z.string() });
  static ReadFileInput = z.object({ path: z.string() });
  static FileStatInput = z.object({ path: z.string() });
  static ReadFileBinaryInput = z.object({ path: z.string() });

  static WriteFileInput = z.object({
    path: z.string(),
    content: z.string(),
  });

  static DeleteFileInput = z.object({ path: z.string() });

  static MoveFileInput = z.object({
    source: z.string(),
    destination: z.string(),
  });

  static SearchFilesInput = z.object({
    path: z.string(),
    query: z.string().min(1),
  });
}

export type ListDirectoryInput = z.infer<typeof FilesystemDtoHelper.ListDirectoryInput>;
export type ReadFileInput = z.infer<typeof FilesystemDtoHelper.ReadFileInput>;
export type FileStatInput = z.infer<typeof FilesystemDtoHelper.FileStatInput>;
export type ReadFileBinaryInput = z.infer<typeof FilesystemDtoHelper.ReadFileBinaryInput>;
export type WriteFileInput = z.infer<typeof FilesystemDtoHelper.WriteFileInput>;
export type DeleteFileInput = z.infer<typeof FilesystemDtoHelper.DeleteFileInput>;
export type MoveFileInput = z.infer<typeof FilesystemDtoHelper.MoveFileInput>;
export type SearchFilesInput = z.infer<typeof FilesystemDtoHelper.SearchFilesInput>;

// tRPC re-exports
export const DeleteFileInput = FilesystemDtoHelper.DeleteFileInput;
export const FileStatInput = FilesystemDtoHelper.FileStatInput;
export const ListDirectoryInput = FilesystemDtoHelper.ListDirectoryInput;
export const MoveFileInput = FilesystemDtoHelper.MoveFileInput;
export const ReadFileBinaryInput = FilesystemDtoHelper.ReadFileBinaryInput;
export const ReadFileInput = FilesystemDtoHelper.ReadFileInput;
export const SearchFilesInput = FilesystemDtoHelper.SearchFilesInput;
export const WriteFileInput = FilesystemDtoHelper.WriteFileInput;

// Backward-compat re-exports from response DTOs
import { FilesystemResponseDto } from '../../inbound/response-dtos/filesystem.response-dto';
export const ListDirectoryOutput = FilesystemResponseDto.ListDirectoryResponse;
export const ReadFileOutput = FilesystemResponseDto.ReadFileResponse;
export const ReadFileBinaryOutput = FilesystemResponseDto.ReadFileBinaryResponse;
export const FileStatOutput = FilesystemResponseDto.FileStatResponse;
export const WriteFileOutput = FilesystemResponseDto.WriteFileResponse;
export const DeleteFileOutput = FilesystemResponseDto.DeleteFileResponse;
export const MoveFileOutput = FilesystemResponseDto.MoveFileResponse;
export const SearchFilesOutput = FilesystemResponseDto.SearchFilesResponse;
export type DirectoryEntry = z.infer<typeof FilesystemResponseDto.DirectoryEntryResponse>;
