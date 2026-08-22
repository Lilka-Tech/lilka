import type { DapContract } from './dap.contract';

export abstract class DapFactory {
  abstract create(): DapContract;
}
