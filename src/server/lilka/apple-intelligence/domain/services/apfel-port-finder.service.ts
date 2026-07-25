import * as net from 'node:net';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

const DEFAULT_BASE_PORT = 8080;
const DEFAULT_MAX_PORT = 8099;

@Injectable()
export class ApfelPortFinder {
  constructor(
    @InjectPinoLogger(ApfelPortFinder.name)
    private readonly logger: PinoLogger,
  ) {}

  async findAvailablePort(): Promise<number> {
    const basePort = Number(process.env.APFEL_BASE_PORT ?? DEFAULT_BASE_PORT);
    const maxPort = Number(process.env.APFEL_MAX_PORT ?? DEFAULT_MAX_PORT);

    for (let port = basePort; port <= maxPort; port++) {
      const available = await this.isPortAvailable(port);
      if (available) {
        this.logger.info(`Found available port for apfel: ${port}`);
        return port;
      }
    }
    throw new Error(`No available port found in range ${basePort}-${maxPort} for apfel server`);
  }

  private isPortAvailable(port: number): Promise<boolean> {
    return new Promise((resolve) => {
      const server = net.createServer();
      server.once('error', () => resolve(false));
      server.once('listening', () => {
        server.close(() => resolve(true));
      });
      server.listen(port, '127.0.0.1');
    });
  }
}
