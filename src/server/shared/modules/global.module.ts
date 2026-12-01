import { Global, Module } from '@nestjs/common';
import { LocalBootstrapState } from '@/server/shared/database/local-bootstrap-state.service';
import { SqliteIntegrityService } from '@/server/shared/database/sqlite-integrity.service';
import { RuntimeInspectionPort } from '@/server/shared/modules/runtime/runtime-inspection.port';
import { RuntimeLivenessService } from '@/server/shared/modules/runtime/runtime-liveness.service';
import { EnvAdapter } from './env/env.adapter';
import { EnvModule } from './env/env.port';
import { FileValidationService } from './filesystem/file-validation.service';
import { HttpPort } from './http/http.port';

@Global()
@Module({
  imports: [EnvModule],
  providers: [EnvAdapter, HttpPort, FileValidationService, RuntimeLivenessService, RuntimeInspectionPort, LocalBootstrapState, SqliteIntegrityService],
  exports: [EnvAdapter, HttpPort, FileValidationService, RuntimeLivenessService, RuntimeInspectionPort, LocalBootstrapState, SqliteIntegrityService],
})
export class GlobalModule {}
