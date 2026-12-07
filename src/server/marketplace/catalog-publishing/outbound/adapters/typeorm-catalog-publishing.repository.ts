import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import type { SaveCatalogArtifactInput } from '../../domain/dtos/catalog-publishing.commands';
import { CatalogEntitlementEntity } from '../../domain/entities/catalog-entitlement.entity';
import { PublishedCatalogArtifactEntity } from '../../domain/entities/published-catalog-artifact.entity';
import { arePublishedArtifactsEqual } from '../../domain/policies/published-artifact-comparison.policy';
import { CatalogPublishingRepository } from '../../domain/repositories/catalog-publishing.repository';

@Injectable()
export class TypeOrmCatalogPublishingRepository extends CatalogPublishingRepository {
  constructor(
    @InjectRepository(PublishedCatalogArtifactEntity)
    private readonly artifactRepo: Repository<PublishedCatalogArtifactEntity>,
    @InjectRepository(CatalogEntitlementEntity)
    private readonly entitlementRepo: Repository<CatalogEntitlementEntity>,
    @InjectPinoLogger(TypeOrmCatalogPublishingRepository.name)
    private readonly logger: PinoLogger,
  ) {
    super();
  }

  async findArtifactById(id: string): Promise<PublishedCatalogArtifactEntity | null> {
    this.logger.debug(`input=${id}`);
    const result = await this.artifactRepo.findOne({ where: { id } });
    this.logger.debug('completed');
    return result;
  }

  async findArtifactByRefAndVersion(ref: string, version: string | null): Promise<PublishedCatalogArtifactEntity | null> {
    this.logger.debug(`input=${JSON.stringify({ ref, version })}`);
    const result = await this.artifactRepo.findOne({ where: { artifactKey: this.artifactKey(ref, version) } });
    this.logger.debug('completed');
    return result;
  }

  async saveArtifact(input: SaveCatalogArtifactInput): Promise<PublishedCatalogArtifactEntity> {
    this.logger.debug(`input=${JSON.stringify({ ref: input.ref, kind: input.kind, version: input.version })}`);
    const existing = await this.artifactRepo.findOne({ where: { artifactKey: this.artifactKey(input.ref, input.version) } });
    if (existing) {
      if (!arePublishedArtifactsEqual(existing.payload, input.payload)) {
        throw new ConflictException('Published catalog artifact is immutable');
      }
      this.logger.debug('completed');
      return existing;
    }
    const saved = await this.artifactRepo.save(
      this.artifactRepo.create({
        artifactKey: this.artifactKey(input.ref, input.version),
        ref: input.ref,
        kind: input.kind,
        version: input.version,
        publisherId: input.publisherId,
        payload: input.payload,
      }),
    );
    this.logger.debug('completed');
    return saved;
  }

  async grantEntitlement(ref: string, userId: string, source = 'share'): Promise<void> {
    this.logger.debug(`input=${JSON.stringify({ ref, userId, source })}`);
    const existing = await this.entitlementRepo.findOne({ where: { ref, userId } });
    if (existing) {
      this.logger.debug('completed');
      return;
    }
    await this.entitlementRepo.save(this.entitlementRepo.create({ ref, userId, source }));
    this.logger.debug('completed');
  }

  async hasEntitlement(ref: string, userId: string | null): Promise<boolean> {
    this.logger.debug(`input=${JSON.stringify({ ref, userId })}`);
    if (!userId) {
      this.logger.debug('completed');
      return false;
    }
    const count = await this.entitlementRepo.count({ where: { ref, userId } });
    this.logger.debug('completed');
    return count > 0;
  }

  private artifactKey(ref: string, version: string | null): string {
    return `${ref}@${version ?? 'unversioned'}`;
  }
}
