import { Global, Module } from '@nestjs/common';
import { HttpPort } from '@/server/shared/ports/http.port';

@Global()
@Module({
  providers: [HttpPort],
  exports: [HttpPort],
})
export class HttpModule {}
