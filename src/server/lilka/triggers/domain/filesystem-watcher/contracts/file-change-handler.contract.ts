export type FileChangeEvent = {
  subscriberId: string;
  filePath: string;
  event: 'add' | 'change';
};

export abstract class FileChangeHandlerContract {
  abstract handle(event: FileChangeEvent): void | Promise<void>;
}
