import { Controller, Get } from '@nestjs/common';
import { DatabaseReadinessService } from '@/server/shared/modules/runtime/database-readiness.service';

@Controller()
export class CodingAgentsHealthController {
  constructor(private readonly databaseReadiness: DatabaseReadinessService) {}

  @Get('health')
  health() {
    return { status: 'ok', service: 'lilka-coding-agents' };
  }

  @Get('ready')
  async ready() {
    const ready = await this.databaseReadiness.isReady();
    return { status: ready ? 'ready' : 'not-ready', service: 'lilka-coding-agents' };
  }
}
