export type FolderFileChangeEvent = {
  folderPath: string;
  filePath: string;
  event: 'add' | 'change';
};

export abstract class PersistentFolderWatchContract {
  abstract setHandler(handler: (event: FolderFileChangeEvent) => void): void;
  abstract acquire(folderPath: string, options?: { filePattern?: string }): void;
  abstract release(folderPath: string, options?: { filePattern?: string }): void;
}
