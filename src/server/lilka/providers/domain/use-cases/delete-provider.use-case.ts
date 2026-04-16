import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ProvidersRepository } from '../repositories/providers.repository';

@Injectable()
export class DeleteProviderUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info(`Deleting provider: ${id}`);
    await this.providersRepository.delete(id);
    this.logger.info(`Completed deleting provider: ${id}`);
  }
}
