import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import type { SmartFolder } from '../types/cowork.types';

@Injectable()
export class QuerySmartFoldersUseCase {
  constructor(private readonly logger: PinoLogger) {}

  async execute(): Promise<SmartFolder[]> {
    this.logger.info('input={}');
    try {
      const folders: SmartFolder[] = [
        { name: 'Para organizar', kind: 'to-organize', count: 0, icon: 'inbox' },
        { name: 'Duplicados', kind: 'duplicates', count: 0, icon: 'copy' },
        { name: 'Screenshots', kind: 'screenshots', count: 0, icon: 'image' },
        { name: 'Recibos', kind: 'receipts', count: 0, icon: 'receipt' },
      ];
      this.logger.info(`completed count=${folders.length}`);
      return folders;
    } catch (error) {
      this.logger.error(`error=${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
}
