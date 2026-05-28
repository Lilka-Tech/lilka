import type { MimeType } from '@/server/shared/helpers/mime.helper';

export type BinaryFileContent = {
  base64: string;
  mimeType: MimeType;
};

export abstract class FileContentContract {
  abstract readText(path: string): Promise<string>;
  abstract readBinary(path: string): Promise<BinaryFileContent>;
  abstract stat(path: string): Promise<{ size: number; isFile: boolean }>;
}
