import { Controller, Get } from '@nestjs/common';
import { DatabaseReadinessService } from '@/server/shared/modules/runtime/database-readiness.service';

@Controller()
export class ApiHealthController {
  constructor(private readonly databaseReadiness: DatabaseReadinessService) {}

  @Get('health')
  health() {
    return { status: 'ok', service: 'lilka-api' };
  }

  @Get('ready')
  async ready() {
    const ready = await this.databaseReadiness.isReady();
    return { status: ready ? 'ready' : 'not-ready', service: 'lilka-api' };
  }
}
