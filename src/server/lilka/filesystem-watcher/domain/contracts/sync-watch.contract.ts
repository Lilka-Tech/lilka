export abstract class SyncWatchContract {
  abstract subscribe(folderPath: string, signal?: AbortSignal, options?: { recursive?: boolean }): AsyncGenerator<boolean>;
}
