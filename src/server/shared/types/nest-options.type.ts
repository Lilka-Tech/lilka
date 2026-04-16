import { LogLevel } from '@nestjs/common';
import { NestFastifyApplication } from '@nestjs/platform-fastify';

export interface CreateNestAppOptions {
  logLevels?: LogLevel[];
  bufferLogs?: boolean;
  disableValidationPipe?: boolean;
  configure?: (app: NestFastifyApplication) => void | Promise<void>;
}
