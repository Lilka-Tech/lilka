export type PersistentWatchConfig = {
  subscriberId: string;
  folderPath: string;
  filePattern?: string;
  watchForAdditions: boolean;
  watchForModifications: boolean;
};

export abstract class PersistentWatchRegistryContract {
  abstract register(config: PersistentWatchConfig): void;
  abstract update(config: PersistentWatchConfig): void;
  abstract unregister(subscriberId: string): void;
}
