import { Controller, Get } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

export interface DesktopHealthResponse {
  product: 'lilka';
  runtime: 'desktop' | 'development';
  version: string;
  database: 'ready' | 'starting';
}

@Controller('health')
export class DesktopHealthController {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @Get()
  health(): DesktopHealthResponse {
    return {
      product: 'lilka',
      runtime: process.env.LILKA_DESKTOP_RUNTIME === 'true' ? 'desktop' : 'development',
      version: process.env.LILKA_APP_VERSION ?? 'development',
      database: this.dataSource.isInitialized ? 'ready' : 'starting',
    };
  }
}
