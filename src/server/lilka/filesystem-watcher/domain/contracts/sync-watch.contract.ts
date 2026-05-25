export abstract class SyncWatchContract {
  abstract subscribe(folderPath: string, signal?: AbortSignal): AsyncGenerator<boolean>;
}
