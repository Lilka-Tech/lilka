import { Injectable } from '@nestjs/common';
import { SqliteVecExtensionService } from '@/server/shared/database/sqlite-vec.service';
import { VectorExtensionContract } from '../../domain/contracts/vector-extension.contract';

/**
 * Binds the knowledge-labs vector-extension port to the global sqlite-vec loader. The adapter lives
 * in the outbound layer, which is permitted to depend on infrastructure modules.
 */
@Injectable()
export class VectorExtensionAdapter extends VectorExtensionContract {
  constructor(private readonly vecExtension: SqliteVecExtensionService) {
    super();
  }

  ensureLoaded(): Promise<void> {
    return this.vecExtension.ensureLoaded();
  }
}
