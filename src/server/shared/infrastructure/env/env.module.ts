import { Global, Module } from '@nestjs/common';
import { EnvAdapter } from './env.adapter';

@Global()
@Module({
  providers: [EnvAdapter],
  exports: [EnvAdapter],
})
export class EnvModule {}
