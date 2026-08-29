export abstract class TigFilesystemContract {
  abstract ensureDirectory(path: string): Promise<void>;
  abstract exists(path: string): Promise<boolean>;
  abstract removeDirectory(path: string): Promise<void>;
  abstract realpath(path: string): Promise<string>;
}
