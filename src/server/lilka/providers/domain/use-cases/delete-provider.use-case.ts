import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ProvidersRepository } from '../repositories/providers.repository';

@Injectable()
export class DeleteProviderUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
  ) {
    this.logger.setContext(DeleteProviderUseCase.name);
  }

  async execute(id: string): Promise<void> {
    this.logger.info(`Deleting provider: ${id}`);
    await this.providersRepository.delete(id);
  }
}
