import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { DapContract } from '../../domain/contracts/dap.contract';
import { DapFactory } from '../../domain/contracts/dap.factory';
import { DapAdapter } from './dap.adapter';

@Injectable()
export class DapFactoryAdapter extends DapFactory {
  constructor(
    @InjectPinoLogger(DapFactoryAdapter.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  create(): DapContract {
    return new DapAdapter(this.logger);
  }
}
