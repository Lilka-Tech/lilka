import type { INestApplication } from '@nestjs/common';

export class NestShutdownHelper {
  static register(app: INestApplication): void {
    app.enableShutdownHooks();
  }
}
