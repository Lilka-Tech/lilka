import { Global, Module } from '@nestjs/common';
import { EnvAdapter } from './env/env.adapter';
import { EnvModule } from './env/env.port';
import { FileValidationService } from './filesystem/file-validation.service';
import { HttpPort } from './http/http.port';

@Global()
@Module({
  imports: [EnvModule],
  providers: [EnvAdapter, HttpPort, FileValidationService],
  exports: [EnvAdapter, HttpPort, FileValidationService],
})
export class GlobalModule {}
