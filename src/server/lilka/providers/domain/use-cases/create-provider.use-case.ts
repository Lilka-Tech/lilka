import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProviderEntity } from '../entities/provider.entity';
import { type ProviderCreateData, ProvidersRepository } from '../repositories/providers.repository';
import { ProviderClassifier } from '../services/provider-classifier.service';
import { UserConfigProjectorService } from '../services/user-config-projector.service';

@Injectable()
export class CreateProviderUseCase {
  constructor(
    @InjectPinoLogger(CreateProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
    @Optional() private readonly userConfig?: UserConfigProjectorService,
  ) {}

  async execute(
    initialData: Omit<ProviderCreateData, 'credentials'> & { credentials?: Array<{ id: string; name: string; apiKey?: string }> },
  ): Promise<ProviderEntity> {
    if (initialData.credentials?.some((credential) => !credential.apiKey)) throw new BadRequestException('Informe a chave de cada credencial nova.');
    let data = initialData as ProviderCreateData;

    const name = data.name.trim();
    if (!name) throw new BadRequestException('O nome do provider não pode ficar vazio.');
    if (['lilka-free', 'custom-models'].includes(name.toLowerCase())) throw new BadRequestException('Este nome é reservado aos modelos personalizados.');
    data = { ...data, name };
    this.logger.info(`Creating provider: ${data.name}`);
    const provider = await this.providersRepository.create({ ...data, billingMode: data.billingMode ?? ProviderClassifier.defaultBillingMode(data.name) });
    try {
      await this.userConfig?.project(provider);
    } catch (error) {
      this.logger.warn(`Could not project provider ${data.name} to ~/.agents: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.logger.info(`Completed creating provider: ${data.name}`);
    return provider;
  }
}
