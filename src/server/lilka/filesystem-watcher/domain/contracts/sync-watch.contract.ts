export abstract class SyncWatchContract {
  /**
   * Yields the list of absolute paths changed since the previous emission. An empty
   * array signals that specific paths could not be determined (e.g. the underlying
   * platform event omitted the filename) and callers should treat it as "unknown,
   * refresh everything" rather than "nothing changed".
   */
  abstract subscribe(folderPath: string, signal?: AbortSignal, options?: { recursive?: boolean }): AsyncGenerator<string[]>;
}
