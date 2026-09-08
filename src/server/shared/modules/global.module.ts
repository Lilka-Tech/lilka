import { Global, Module } from '@nestjs/common';
import { RuntimeLivenessService } from '@/server/shared/modules/runtime/runtime-liveness.service';
import { EnvAdapter } from './env/env.adapter';
import { EnvModule } from './env/env.port';
import { FileValidationService } from './filesystem/file-validation.service';
import { HttpPort } from './http/http.port';

@Global()
@Module({
  imports: [EnvModule],
  providers: [EnvAdapter, HttpPort, FileValidationService, RuntimeLivenessService],
  exports: [EnvAdapter, HttpPort, FileValidationService, RuntimeLivenessService],
})
export class GlobalModule {}
