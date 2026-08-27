import { Controller, Get } from '@nestjs/common';
import { DataSource } from 'typeorm';

@Controller()
export class ApiHealthController {
  constructor(private readonly dataSource: DataSource) {}

  @Get('health')
  health() {
    return { status: 'ok', service: 'lilka-api' };
  }

  @Get('ready')
  async ready() {
    if (!this.dataSource.isInitialized) {
      return { status: 'not-ready', service: 'lilka-api' };
    }

    await this.dataSource.query('SELECT 1');
    return { status: 'ready', service: 'lilka-api' };
  }
}
