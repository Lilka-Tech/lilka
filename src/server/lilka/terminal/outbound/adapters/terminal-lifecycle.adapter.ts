import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { TerminalService } from '../../domain/services/terminal.service';

/**
 * Framework adapter that bridges NestJS shutdown events to the
 * framework-agnostic {@link TerminalService}. Keeping `OnModuleDestroy` out
 * of the domain layer is required by the hexagonal architecture spec — the
 * domain service already exposes `destroyAll()` as a plain method.
 */
@Injectable()
export class TerminalLifecycleAdapter implements OnModuleDestroy {
  constructor(private readonly terminalService: TerminalService) {}

  onModuleDestroy(): void {
    this.terminalService.destroyAll();
  }
}
