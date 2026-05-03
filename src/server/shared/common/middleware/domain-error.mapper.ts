import { Injectable } from '@nestjs/common';

@Injectable()
export class DomainErrorMapper {
  async runMapped<T>(fn: () => Promise<T>): Promise<T> {
    return fn();
  }
}
