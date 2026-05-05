import type { NestFastifyApplication } from '@nestjs/platform-fastify';

export class NestShutdownHelper {
  static register(app: NestFastifyApplication): void {
    let closing = false;

    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, async () => {
        if (closing) return;
        closing = true;
        try {
          await app.close();
          process.exit(0);
        } catch (error) {
          console.error(error);
          process.exit(1);
        }
      });
    }
  }
}
