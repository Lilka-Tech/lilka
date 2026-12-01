import { Injectable } from '@nestjs/common';

/** Shared project reconciliation must wait until local migrations and canonical seeds finish. */
@Injectable()
export class LocalBootstrapState {
  private complete = false;

  markComplete(): void {
    this.complete = true;
  }

  isComplete(): boolean {
    return this.complete;
  }
}
