import * as net from 'node:net';
import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

const BASE_PORT = 8080;
const MAX_PORT = 8099;

@Injectable()
export class ApfelPortFinder {
  constructor(
    @InjectPinoLogger(ApfelPortFinder.name)
    private readonly logger: PinoLogger,
  ) {}

  async findAvailablePort(): Promise<number> {
    for (let port = BASE_PORT; port <= MAX_PORT; port++) {
      const available = await this.isPortAvailable(port);
      if (available) {
        this.logger.info(`Found available port for apfel: ${port}`);
        return port;
      }
    }
    throw new Error(`No available port found in range ${BASE_PORT}-${MAX_PORT} for apfel server`);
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
