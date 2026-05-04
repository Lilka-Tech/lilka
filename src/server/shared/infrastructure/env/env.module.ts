import { Global, Module } from '@nestjs/common';
import { EnvAdapter } from './env.adapter';

// TODO: @Global() mantido pois EnvAdapter é usado em 5+ módulos diferentes (billing, appearance, conversations, marketplace-proxy)
// e apenas o AppModule o importa. Remover causaria uma cascata de imports desnecessários.
@Global()
@Module({
  providers: [EnvAdapter],
  exports: [EnvAdapter],
})
export class EnvModule {}
