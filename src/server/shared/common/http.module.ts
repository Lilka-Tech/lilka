import { Module } from '@nestjs/common';
import { HttpPort } from '@/server/shared/ports/http.port';

@Module({
  providers: [HttpPort],
  exports: [HttpPort],
})
export class HttpModule {}
