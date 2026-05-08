import { Global, Module } from '@nestjs/common';
import { EnvModule } from './env/env.port';
import { CustomOpenAiCompatibleProviderFactory } from './ai/custom-openai.port';
import { AiPort } from './ai/ai.port';
import { EnvAdapter } from './env/env.adapter';
import { HttpPort } from './http/http.port';

@Global()
@Module({
  imports: [EnvModule],
  providers: [AiPort, CustomOpenAiCompatibleProviderFactory, HttpPort],
  exports: [AiPort, EnvAdapter, HttpPort],
})
export class GlobalModule {}
