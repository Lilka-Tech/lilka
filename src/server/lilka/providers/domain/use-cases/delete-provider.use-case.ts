import { ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProvidersRepository } from '../repositories/providers.repository';
import { ProviderClassifier } from '../services/provider-classifier.service';
import { UserConfigProjectorService } from '../services/user-config-projector.service';

@Injectable()
export class DeleteProviderUseCase {
  constructor(
    @InjectPinoLogger(DeleteProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
    @Optional() private readonly userConfig?: UserConfigProjectorService,
  ) {}

  async execute(id: string): Promise<void> {
    this.logger.info(`Deleting provider: ${id}`);
    const provider = await this.providersRepository.findById(id);
    if (!provider) {
      throw new NotFoundException(`Provider ${id} not found`);
    }
    if (ProviderClassifier.isKnown(provider.name)) {
      throw new ForbiddenException('System providers cannot be deleted');
    }
    await this.providersRepository.delete(id);
    try {
      await this.userConfig?.remove(provider.name);
    } catch (error) {
      this.logger.warn(`Could not remove provider ${provider.name} from ~/.agents: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.logger.info(`Completed deleting provider: ${id}`);
  }
}
