import { Global, Module } from '@nestjs/common';
import { LocalBootstrapState } from './local-bootstrap-state.service';
import { SqliteIntegrityService } from './sqlite-integrity.service';
import { SqliteVecExtensionService } from './sqlite-vec.service';

/**
 * Shared, global database lifecycle services for the local SQLite runtime: integrity checks/WAL
 * checkpointing and the required `sqlite-vec` extension loader. Global so any module (e.g. Knowledge
 * Labs vector search) can inject the vec loader without re-providing it and duplicating its cache.
 */
@Global()
@Module({
  providers: [SqliteIntegrityService, SqliteVecExtensionService, LocalBootstrapState],
  exports: [SqliteIntegrityService, SqliteVecExtensionService, LocalBootstrapState],
})
export class DatabaseModule {}
