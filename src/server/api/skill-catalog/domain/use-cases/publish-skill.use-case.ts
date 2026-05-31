import { ConflictException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import { arePublishedArtifactsEqual } from '@/server/shared/marketplace/policies/published-artifact-comparison.policy';
import type { PublishSkillCommand } from '../dtos/publish-skill.command';
import type { SkillCatalogEntryEntity } from '../entities/skill-catalog-entry.entity';
import { SkillCatalogRepository } from '../repositories/skill-catalog.repository';

@Injectable()
export class PublishSkillUseCase {
  constructor(
    @InjectPinoLogger(PublishSkillUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: SkillCatalogRepository,
    private readonly catalogPublishing: CatalogArtifactStore,
  ) {}

  async execute(publisherId: string, input: PublishSkillCommand): Promise<SkillCatalogEntryEntity> {
    this.logger.info(`Publishing skill name="${input.name}" by publisher=${publisherId}`);
    const ref = `lilka-published:${publisherId}/${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    const existing = await this.repository.findByRef(ref);
    const existingArtifact = existing?.artifactId
      ? await this.catalogPublishing.findArtifactById(existing.artifactId)
      : await this.catalogPublishing.findArtifactByRefAndVersion(ref, existing?.version ?? null);
    const existingPayload = existingArtifact?.payload;
    const existingFiles = existingPayload?.files ?? existing?.files;
    const existingScripts = existingPayload?.scripts ?? existing?.scripts;
    if (
      existing?.status === 'published' &&
      (!arePublishedArtifactsEqual(existingFiles, input.files) || !arePublishedArtifactsEqual(existingScripts, input.scripts))
    ) {
      throw new ConflictException('Published skill artifact is immutable');
    }
    const artifact = await this.catalogPublishing.saveArtifact({
      ref,
      kind: 'skill',
      version: input.version ?? null,
      publisherId,
      payload: { files: input.files, scripts: input.scripts },
    });
    const entry = await this.repository.upsertByRef({
      ref,
      name: input.name,
      description: input.description,
      source: 'lilka-published',
      files: input.files,
      scripts: input.scripts,
      artifactId: artifact.id,
      version: input.version ?? null,
      publisherId,
      price: input.price,
      currency: input.currency,
      tags: input.tags,
      status: 'published',
      publishedAt: new Date(),
      lastIndexedAt: new Date(),
    });
    await this.catalogPublishing.grantEntitlement(ref, publisherId, 'owner');
    this.logger.info(`Skill published id=${entry.id} ref=${ref}`);
    return entry;
  }
}
