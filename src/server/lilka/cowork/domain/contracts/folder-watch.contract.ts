import type { FolderChangeEvent } from '../dtos/cowork.dto';

export abstract class FolderWatchContract {
  abstract subscribe(folderPath: string): AsyncGenerator<FolderChangeEvent>;
}
