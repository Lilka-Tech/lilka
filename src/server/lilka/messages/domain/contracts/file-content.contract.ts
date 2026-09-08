import type { MimeType } from '@/server/shared/helpers/mime.helper';

export type BinaryFileContent = {
  base64: string;
  mimeType: MimeType;
};

export abstract class FileContentContract {
  abstract readText(path: string, projectId?: string | null): Promise<string>;
  abstract readBinary(path: string, projectId?: string | null): Promise<BinaryFileContent>;
  abstract stat(path: string, projectId?: string | null): Promise<{ size: number; isFile: boolean }>;
}
