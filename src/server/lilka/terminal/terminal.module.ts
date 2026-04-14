import { Module } from '@nestjs/common';
import { LoggerContract } from './domain/contracts/logger.contract';
import { TerminalServiceContract } from './domain/contracts/terminal-service.contract';
import { TerminalService } from './domain/services/terminal.service';
import { TerminalRouter } from './inbound/routers/terminal.router';
import { LoggerAdapter } from './outbound/adapters/logger.adapter';
import { TerminalAdapter } from './outbound/adapters/terminal.adapter';
import { TerminalLifecycleAdapter } from './outbound/adapters/terminal-lifecycle.adapter';

@Module({
  providers: [
    TerminalRouter,
    TerminalService,
    TerminalLifecycleAdapter,
    TerminalAdapter,
    {
      provide: TerminalServiceContract,
      useClass: TerminalAdapter,
    },
  ],
  exports: [TerminalService, TerminalServiceContract],
})
export class TerminalModule {}
