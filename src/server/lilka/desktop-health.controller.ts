import { Controller, Get } from '@nestjs/common';
import { DatabaseReadinessService } from '@/server/shared/modules/runtime/database-readiness.service';
import { RuntimeLivenessService } from '@/server/shared/modules/runtime/runtime-liveness.service';

export interface DesktopHealthResponse {
  product: 'lilka';
  runtime: 'desktop' | 'development';
  version: string;
  database: 'ready' | 'starting';
  liveness: {
    activeGenerations: number;
    eventLoopLagMs: number;
  };
}

@Controller('health')
export class DesktopHealthController {
  constructor(
    private readonly databaseReadiness: DatabaseReadinessService,
    private readonly runtimeLiveness: RuntimeLivenessService,
  ) {}

  @Get()
  health(): DesktopHealthResponse {
    return {
      product: 'lilka',
      runtime: process.env.LILKA_DESKTOP_RUNTIME === 'true' ? 'desktop' : 'development',
      version: process.env.LILKA_APP_VERSION ?? 'development',
      database: this.databaseReadiness.isInitialized() ? 'ready' : 'starting',
      liveness: this.runtimeLiveness.snapshot(),
    };
  }
}
