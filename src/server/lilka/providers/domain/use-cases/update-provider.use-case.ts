import { BadRequestException, ForbiddenException, Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ProviderBillingMode } from '@/server/shared/enums/ai/provider-billing-mode.enum';
import type { AuthFieldTarget } from '@/server/shared/enums/auth/auth-field-target.enum';
import { ModelSyncContract } from '../contracts/model-sync.contract';
import type { ProviderEntity } from '../entities/provider.entity';
import { ProvidersRepository, type ProviderUpdateData } from '../repositories/providers.repository';
import { ProviderClassifier } from '../services/provider-classifier.service';
import { UserConfigProjectorService } from '../services/user-config-projector.service';
import { QueryProviderByIdUseCase } from './query-provider-by-id.use-case';

@Injectable()
export class UpdateProviderUseCase {
  constructor(
    @InjectPinoLogger(UpdateProviderUseCase.name)
    private readonly logger: PinoLogger,
    private readonly providersRepository: ProvidersRepository,
    private readonly modelSync: ModelSyncContract,
    private readonly queryProviderByIdUseCase: QueryProviderByIdUseCase,
    @Optional() private readonly userConfig?: UserConfigProjectorService,
  ) {}

  async execute(
    initialData: Omit<ProviderUpdateData, 'authFields' | 'credentials'> & {
      credentials?: Array<{ id: string; name: string; apiKey?: string }>;
      authFields?: Array<{ target: AuthFieldTarget; name: string; value?: string; prefix?: string; preserveValueFrom?: { target: string; name: string } }>;
    },
    expectedConfiguration?: ProviderEntity,
  ): Promise<ProviderEntity | null> {
    let data = initialData as ProviderUpdateData;

    this.logger.info(`Updating provider: ${data.id}`);
    const existingProvider = await this.queryProviderByIdUseCase.execute(data.id);
    if (!existingProvider) return null;

    if (initialData.credentials !== undefined) {
      data = {
        ...data,
        credentials: initialData.credentials.map((credential) => {
          const stored = existingProvider.credentials?.find((item) => item.id === credential.id);
          if (!stored && !credential.apiKey) throw new BadRequestException('A credencial não existe mais. Informe sua chave.');
          const apiKey = credential.apiKey ?? stored?.apiKey ?? '';
          return { id: credential.id, name: credential.name, apiKey };
        }),
      };
    }

    if (initialData.authFields !== undefined) {
      data = {
        ...data,
        authFields: initialData.authFields.map((field) => {
          const reference = field.preserveValueFrom;
          const value =
            field.value ??
            (reference
              ? existingProvider.authFields?.find((existing) => existing.target === reference.target && existing.name === reference.name)?.value
              : undefined);
          if (!value) throw new BadRequestException('A credencial preservada não existe mais. Reabra a configuração e tente novamente.');
          return { target: field.target, name: field.name, value, ...(field.prefix !== undefined ? { prefix: field.prefix } : {}) };
        }),
      };
    }

    if (data.name !== undefined) {
      const name = data.name.trim();
      if (!name) throw new BadRequestException('O nome do provider não pode ficar vazio.');
      if (name !== existingProvider.name && (ProviderClassifier.isKnown(existingProvider.name) || ProviderClassifier.isKnown(name.toLowerCase()))) {
        throw new ForbiddenException(
          'O nome de um provider de sistema identifica sua integração e não pode ser alterado nem atribuído a um provider customizado.',
        );
      }
      data = { ...data, name };
    }

    const apiKeyChanged = data.apiKey && data.apiKey !== existingProvider.apiKey;
    const authFieldsChanged = data.authFields && JSON.stringify(data.authFields) !== JSON.stringify(existingProvider.authFields ?? []);
    const baseUrlChanged = data.baseUrl && data.baseUrl !== existingProvider.baseUrl;
    const resolvedTemplateUrl = Boolean(
      baseUrlChanged &&
        ProviderClassifier.hasUnconfiguredBaseUrlTemplate(existingProvider.baseUrl) &&
        !ProviderClassifier.hasUnconfiguredBaseUrlTemplate(data.baseUrl),
    );
    const isLocal = ProviderClassifier.isLocal(existingProvider.name);
    const isKnown = ProviderClassifier.isKnown(existingProvider.name);
    const shouldSeedModels = isKnown && (apiKeyChanged || authFieldsChanged || (isLocal && baseUrlChanged) || resolvedTemplateUrl);

    const { id, ...payload } = data;
    const configuredLocally = Boolean(
      data.apiKey || data.credentials?.some((credential) => credential.apiKey) || data.authFields?.some((field) => field.value) || (isLocal && data.baseUrl),
    );
    const update = { ...payload, ...(configuredLocally ? { configurationRequired: false } : {}) };
    if (expectedConfiguration) await this.providersRepository.updateIfUnchanged(id, expectedConfiguration, update);
    else await this.providersRepository.update(id, update);
    const updatedProvider = await this.queryProviderByIdUseCase.execute(id);

    if (data.billingMode === ProviderBillingMode.LOCAL) {
      await this.modelSync.clearPricing(id);
    }

    if (shouldSeedModels && updatedProvider) {
      await this.modelSync.seedModels(
        updatedProvider.id,
        {
          name: updatedProvider.name,
          baseUrl: updatedProvider.baseUrl,
          authFields: updatedProvider.authFields,
        },
        updatedProvider.apiKey,
      );
    }

    if (updatedProvider) {
      try {
        await this.userConfig?.project(updatedProvider);
      } catch (error) {
        this.logger.warn(`Could not project provider ${updatedProvider.name} to ~/.agents: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    this.logger.info(`Completed updating provider: ${data.id}`);
    return updatedProvider;
  }
}
