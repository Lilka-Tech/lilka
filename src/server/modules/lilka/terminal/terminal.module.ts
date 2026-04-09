import { Module } from '@nestjs/common';
import { TerminalService } from './domain/services/terminal.service';
import { TerminalRouter } from './inbound/routers/terminal.router';

@Module({
  providers: [TerminalRouter, TerminalService],
  exports: [TerminalService],
})
export class TerminalModule {}
