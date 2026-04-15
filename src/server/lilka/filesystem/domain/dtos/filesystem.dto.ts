import { z } from 'zod';

export class FilesystemDtoHelper {
  static ListDirectoryInput = z.string();
  static ReadFileInput = z.string();
  static FileStatInput = z.string();
  static ReadFileBinaryInput = z.string();

  static WriteFileInput = z.object({
    path: z.string(),
    content: z.string(),
  });

  static DeleteFileInput = z.string();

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

// Backward-compat re-exports — canonical definitions now in inbound/response-dtos/
import { FilesystemResponseDto } from '../../inbound/response-dtos/filesystem.response-dto';
export const DirectoryEntrySchema = FilesystemResponseDto.DirectoryEntryResponse;
export const ListDirectoryOutput = FilesystemResponseDto.ListDirectoryResponse;
export const ReadFileOutput = FilesystemResponseDto.ReadFileResponse;
export const FileStatSchema = FilesystemResponseDto.FileStatResponse;
export const FileStatOutput = FilesystemResponseDto.FileStatResponse;
export const ReadFileBinaryOutput = FilesystemResponseDto.ReadFileBinaryResponse;
export const WriteFileOutput = FilesystemResponseDto.WriteFileResponse;
export const DeleteFileOutput = FilesystemResponseDto.DeleteFileResponse;
export const MoveFileOutput = FilesystemResponseDto.MoveFileResponse;
export const SearchResultSchema = FilesystemResponseDto.SearchResultResponse;
export const SearchFilesOutput = FilesystemResponseDto.SearchFilesResponse;
export type DirectoryEntry = z.infer<typeof FilesystemResponseDto.DirectoryEntryResponse>;
export type ListDirectoryOutput = z.infer<typeof FilesystemResponseDto.ListDirectoryResponse>;
export type ReadFileOutput = z.infer<typeof FilesystemResponseDto.ReadFileResponse>;
export type FileStat = z.infer<typeof FilesystemResponseDto.FileStatResponse>;
export type FileStatOutput = z.infer<typeof FilesystemResponseDto.FileStatResponse>;
export type ReadFileBinaryOutput = z.infer<typeof FilesystemResponseDto.ReadFileBinaryResponse>;
export type WriteFileOutput = z.infer<typeof FilesystemResponseDto.WriteFileResponse>;
export type DeleteFileOutput = z.infer<typeof FilesystemResponseDto.DeleteFileResponse>;
export type MoveFileOutput = z.infer<typeof FilesystemResponseDto.MoveFileResponse>;
export type SearchResult = z.infer<typeof FilesystemResponseDto.SearchResultResponse>;
export type SearchFilesOutput = z.infer<typeof FilesystemResponseDto.SearchFilesResponse>;
