import type { WorkspaceChangeEvent } from '../dtos/filesystem.dto';

export abstract class FilesystemWatchContract {
  abstract subscribe(rootPath: string): AsyncGenerator<WorkspaceChangeEvent>;
}
