import { Controller, Get } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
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
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly runtimeLiveness: RuntimeLivenessService,
  ) {}

  @Get()
  health(): DesktopHealthResponse {
    return {
      product: 'lilka',
      runtime: process.env.LILKA_DESKTOP_RUNTIME === 'true' ? 'desktop' : 'development',
      version: process.env.LILKA_APP_VERSION ?? 'development',
      database: this.dataSource.isInitialized ? 'ready' : 'starting',
      liveness: this.runtimeLiveness.snapshot(),
    };
  }
}
