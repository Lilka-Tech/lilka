import { Global, Module } from '@nestjs/common';
import { HttpPort } from './ports/http.port';

@Global()
@Module({
  providers: [HttpPort],
  exports: [HttpPort],
})
export class HelpersModule {}
