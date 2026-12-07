import { Global, Module } from '@nestjs/common';
import { LocalBootstrapState } from '@/server/shared/database/local-bootstrap-state.service';
import { SqliteIntegrityService } from '@/server/shared/database/sqlite-integrity.service';
import { ConversationRunSettlementBus } from '@/server/shared/modules/runtime/conversation-run-settlement.bus';
import { RuntimeInspectionPort } from '@/server/shared/modules/runtime/runtime-inspection.port';
import { RuntimeLivenessService } from '@/server/shared/modules/runtime/runtime-liveness.service';
import { EnvAdapter } from './env/env.adapter';
import { EnvModule } from './env/env.port';
import { FileValidationService } from './filesystem/file-validation.service';
import { HttpPort } from './http/http.port';

@Global()
@Module({
  imports: [EnvModule],
  providers: [
    EnvAdapter,
    HttpPort,
    FileValidationService,
    RuntimeLivenessService,
    RuntimeInspectionPort,
    LocalBootstrapState,
    SqliteIntegrityService,
    ConversationRunSettlementBus,
  ],
  exports: [
    EnvAdapter,
    HttpPort,
    FileValidationService,
    RuntimeLivenessService,
    RuntimeInspectionPort,
    LocalBootstrapState,
    SqliteIntegrityService,
    ConversationRunSettlementBus,
  ],
})
export class GlobalModule {}
