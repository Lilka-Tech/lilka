import { ConflictException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import { resolvePublicationVersion } from '@/server/shared/marketplace/policies/publication-version.policy';
import { arePublishedArtifactsEqual } from '@/server/shared/marketplace/policies/published-artifact-comparison.policy';
import type { PublishAgencyCommand } from '../dtos/publish-agency.command';
import type { AgencyCatalogEntryEntity } from '../entities/agency-catalog-entry.entity';
import { AgencyCatalogRepository } from '../repositories/agency-catalog.repository';

@Injectable()
export class PublishAgencyUseCase {
  constructor(
    @InjectPinoLogger(PublishAgencyUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: AgencyCatalogRepository,
    private readonly catalogPublishing: CatalogArtifactStore,
  ) {}

  async execute(publisherId: string, input: PublishAgencyCommand): Promise<AgencyCatalogEntryEntity> {
    this.logger.info(`Publishing ${input.type} name="${input.name}" by publisher=${publisherId}`);
    const version = resolvePublicationVersion(input.version, input.packageJson);
    const ref = `${input.type}:${publisherId}/${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    const existing = await this.repository.findByRef(ref);
    const existingArtifact = existing?.artifactId
      ? await this.catalogPublishing.findArtifactById(existing.artifactId)
      : await this.catalogPublishing.findArtifactByRefAndVersion(ref, existing?.version ?? null);
    const existingPayload = existingArtifact?.payload ?? existing?.packageJson;
    if (existing?.status === 'published' && (existing.version ?? null) === version && !arePublishedArtifactsEqual(existingPayload, input.packageJson)) {
      throw new ConflictException('Published package artifact is immutable');
    }
    const artifact = await this.catalogPublishing.saveArtifact({
      ref,
      kind: input.type,
      version,
      publisherId,
      payload: input.packageJson,
    });
    const entry = await this.repository.save({
      ref,
      name: input.name,
      description: input.description,
      type: input.type,
      packageJson: input.packageJson,
      artifactId: artifact.id,
      version,
      publisherId,
      price: input.price,
      currency: input.currency,
      tags: input.tags,
      status: 'published',
      publishedAt: new Date(),
    });
    await this.catalogPublishing.grantEntitlement(ref, publisherId, 'owner');
    this.logger.info(`Published id=${entry.id} ref=${ref}`);
    return entry;
  }
}
