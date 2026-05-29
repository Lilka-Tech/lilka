import { Global, Module } from '@nestjs/common';
import { EnvAdapter } from './env/env.adapter';
import { EnvModule } from './env/env.port';
import { HttpPort } from './http/http.port';

@Global()
@Module({
  imports: [EnvModule],
  providers: [EnvAdapter, HttpPort],
  exports: [EnvAdapter, HttpPort],
})
export class GlobalModule {}
