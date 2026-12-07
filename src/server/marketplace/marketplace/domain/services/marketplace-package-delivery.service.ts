import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { DataSource, In, Not } from 'typeorm';
import { MarketplacePackageStorageContract } from '../contracts/marketplace-package-storage.contract';
import {
  type MarketplaceArtifactMetadata,
  type MarketplaceArtifactType,
  MarketplaceDownloadTicketEntity,
  MarketplaceListingVersionEntity,
  MarketplacePackageSubmissionEntity,
  type MarketplacePluginMetadata,
} from '../entities/marketplace.entities';
import { MarketplaceService } from './marketplace.service';
import { MarketplaceGitPublicationService } from './marketplace-git-publication.service';
import { MarketplacePluginValidatorService } from './marketplace-plugin-validator.service';
import { MarketplaceToolValidatorService } from './marketplace-tool-validator.service';

const MAX_PACKAGE_BYTES = 100 * 1024 * 1024;

@Injectable()
export class MarketplacePackageDeliveryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: MarketplacePackageStorageContract,
    private readonly marketplace: MarketplaceService,
    private readonly pluginValidator: MarketplacePluginValidatorService,
    @Optional() private readonly toolValidator?: MarketplaceToolValidatorService,
    @Optional() private readonly gitPublication?: MarketplaceGitPublicationService,
  ) {}

  async createSubmission(input: {
    sellerTenantId: string;
    actorId: string;
    idempotencyKey: string;
    artifactRef: string;
    version: string;
    digest: string;
    priceMinor: number;
    currency: string;
    licenseCode: string;
    permissions?: Record<string, unknown>;
    support?: Record<string, unknown>;
    artifactType?: MarketplaceArtifactType;
    pluginMetadata?: MarketplaceArtifactMetadata;
  }) {
    if ((input.artifactType === 'tool' || input.artifactType === 'toolPack') && process.env.LILKA_CUSTOM_TOOLS_PUBLISH_ENABLED === 'false')
      throw new BadRequestException('Custom tool publication is disabled by feature flag');
    if (!input.actorId?.trim()) throw new BadRequestException('An authenticated publication actor is required');
    if (input.pluginMetadata?.redistributionAttested !== true) throw new BadRequestException('Explicit redistribution attestation is required');
    if (input.priceMinor === 0)
      throw new BadRequestException('Free packages must be published from the app with Publish to GitHub, using your own payload repository.');
    if (!input.idempotencyKey.trim()) throw new BadRequestException('Idempotency-Key is required');
    if (!/^[a-f0-9]{64}$/i.test(input.digest)) throw new BadRequestException('A SHA-256 digest is required');
    if (!/^[A-Za-z0-9-.+]{1,64}$/.test(input.licenseCode)) throw new BadRequestException('A valid SPDX-style license code is required');
    const repo = this.dataSource.getRepository(MarketplacePackageSubmissionEntity);
    let submission = await repo.findOneBy({
      sellerTenantId: input.sellerTenantId,
      idempotencyKey: input.idempotencyKey,
    });
    if (
      submission &&
      (submission.artifactRef !== input.artifactRef ||
        submission.version !== input.version ||
        submission.declaredDigest !== input.digest.toLowerCase() ||
        submission.artifactType !== (input.artifactType ?? input.pluginMetadata?.artifactType ?? 'plugin'))
    )
      throw new ConflictException('Idempotency-Key was already used for a different marketplace artifact');
    if (!submission)
      submission = await repo.save(
        repo.create({
          id: randomUUID(),
          sellerTenantId: input.sellerTenantId,
          idempotencyKey: input.idempotencyKey,
          artifactRef: input.artifactRef,
          version: input.version,
          declaredDigest: input.digest.toLowerCase(),
          artifactType: input.artifactType ?? input.pluginMetadata?.artifactType ?? 'plugin',
          commercial: {
            priceMinor: input.priceMinor,
            currency: input.currency,
            licenseCode: input.licenseCode,
            permissions: input.permissions,
            support: input.support,
            redistributionAttestation: {
              actorId: input.actorId,
              tenantId: input.sellerTenantId,
              termsVersion: 'redistribution-v1',
              acceptedAt: new Date().toISOString(),
              artifactRef: input.artifactRef,
              artifactVersion: input.version,
              digest: input.digest.toLowerCase(),
            },
          },
          pluginMetadata: input.pluginMetadata ?? {},
          temporaryObjectKey: `marketplace/submissions/${input.sellerTenantId}/${randomUUID()}`,
          immutableObjectKey: null,
          etag: null,
          size: null,
          status: 'created',
          error: null,
          listingVersionId: null,
          publicationRef: null,
        }),
      );
    return {
      submission,
      uploadUrl: await this.storage.createUploadUrl(submission.temporaryObjectKey, 15 * 60),
      expiresInSeconds: 15 * 60,
    };
  }

  async confirmUpload(id: string, sellerTenantId: string) {
    const repo = this.dataSource.getRepository(MarketplacePackageSubmissionEntity);
    const claim = await repo.update(
      { id, sellerTenantId, status: Not(In(['validating', 'awaiting_moderation', 'publishing', 'published'])) },
      { status: 'validating' },
    );
    if (!claim.affected) {
      const current = await repo.findOneBy({ id, sellerTenantId });
      if (!current) throw new NotFoundException('Submission not found');
      return current;
    }
    const submission = await repo.findOneByOrFail({ id, sellerTenantId });
    try {
      const object = await this.storage.sha256(submission.temporaryObjectKey, MAX_PACKAGE_BYTES);
      if (object.digest !== submission.declaredDigest) throw new ConflictException('Uploaded package digest does not match the submission');
      if ('artifactType' in submission.pluginMetadata && submission.pluginMetadata.artifactType === 'plugin') {
        submission.pluginMetadata = await this.pluginValidator.validate(
          await this.storage.readObject(submission.temporaryObjectKey, MAX_PACKAGE_BYTES),
          submission.pluginMetadata as MarketplacePluginMetadata,
        );
      }
      if (submission.artifactType === 'tool' || submission.artifactType === 'toolPack') {
        if (!this.toolValidator) throw new BadRequestException('Tool package validator is unavailable');
        submission.pluginMetadata = await this.toolValidator.validate(
          await this.storage.readObject(submission.temporaryObjectKey, MAX_PACKAGE_BYTES),
          submission.artifactType,
          submission.pluginMetadata as MarketplaceArtifactMetadata,
          { artifactRef: submission.artifactRef, version: submission.version },
        );
      }
      const immutableObjectKey = `marketplace/packages/${object.digest}`;
      await this.storage.promote(submission.temporaryObjectKey, immutableObjectKey);
      submission.immutableObjectKey = immutableObjectKey;
      submission.etag = object.etag;
      submission.size = object.size;
      submission.status = 'awaiting_moderation';
      submission.error = null;
    } catch (error) {
      submission.status = 'rejected';
      submission.error = error instanceof Error ? error.message : String(error);
    }
    return repo.save(submission);
  }

  async approve(id: string, tenantId: string) {
    const repo = this.dataSource.getRepository(MarketplacePackageSubmissionEntity);
    const submission = await repo.findOneBy({ id, sellerTenantId: tenantId });
    if (!submission) throw new NotFoundException('Submission not found');
    if (submission.status === 'published') return submission;
    if ((submission.commercial.priceMinor ?? 0) === 0)
      throw new BadRequestException('Free packages must be published from the app with Publish to GitHub, using your own payload repository.');
    if (submission.status !== 'awaiting_moderation' && submission.status !== 'publication_failed')
      throw new ConflictException('Submission is not ready for publication');
    submission.status = 'publishing';
    await repo.save(submission);
    try {
      const listing = submission.listingVersionId
        ? await this.dataSource.getRepository(MarketplaceListingVersionEntity).findOneByOrFail({ id: submission.listingVersionId })
        : await this.marketplace.createListing({
            artifactRef: submission.artifactRef,
            version: submission.version,
            sellerTenantId: submission.sellerTenantId,
            digest: submission.declaredDigest,
            artifactType: submission.artifactType,
            priceMinor: submission.commercial.priceMinor ?? 0,
            currency: submission.commercial.currency ?? 'USD',
            licenseCode: submission.commercial.licenseCode ?? 'proprietary',
            permissions: submission.commercial.permissions,
            support: submission.commercial.support,
            objectKey: submission.immutableObjectKey,
            pluginMetadata: submission.pluginMetadata,
          });
      submission.listingVersionId = listing.id;
      if ((submission.commercial.priceMinor ?? 0) > 0) {
        listing.objectKey = submission.immutableObjectKey;
        await this.dataSource.getRepository(MarketplaceListingVersionEntity).save(listing);
        await this.marketplace.publishListing(listing.id, submission.sellerTenantId);
        submission.publicationRef = `private:${submission.declaredDigest}`;
        submission.status = 'published';
        submission.error = null;
        return repo.save(submission);
      }
      if (!this.gitPublication || !submission.immutableObjectKey) throw new BadRequestException('Marketplace Git publication is unavailable');
      submission.publicationRef = await this.gitPublication.createProposal(
        submission,
        await this.storage.readObject(submission.immutableObjectKey, MAX_PACKAGE_BYTES),
      );
      submission.status = 'publishing';
      return repo.save(submission);
    } catch (error) {
      submission.status = 'publication_failed';
      submission.error = error instanceof Error ? error.message : String(error);
      return repo.save(submission);
    }
  }

  async confirmPublication(id: string, commitSha: string) {
    if (!/^[a-f0-9]{40}$/.test(commitSha)) throw new BadRequestException('A full Git commit SHA is required');
    const candidate = await this.dataSource.getRepository(MarketplacePackageSubmissionEntity).findOneBy({ id });
    if (!candidate) throw new NotFoundException('Submission not found');
    if (!this.gitPublication) throw new BadRequestException('Marketplace Git publication is unavailable');
    if (candidate.status === 'published') {
      if (candidate.publicationRef !== commitSha) throw new ConflictException('Submission was published at another commit');
      return candidate;
    }
    if (candidate.status !== 'publishing' || !candidate.listingVersionId || !candidate.immutableObjectKey)
      throw new ConflictException('Submission is not publishing');
    await this.gitPublication.verifyMergedPublication(candidate, commitSha, await this.storage.readObject(candidate.immutableObjectKey, MAX_PACKAGE_BYTES));
    return this.dataSource.transaction(async (manager) => {
      const submission = await manager.findOneByOrFail(MarketplacePackageSubmissionEntity, { id });
      if (submission.status === 'published') {
        if (submission.publicationRef !== commitSha) throw new ConflictException('Submission was published at another commit');
        return submission;
      }
      if (submission.status !== 'publishing' || !submission.listingVersionId) throw new ConflictException('Submission is not publishing');
      const listing = await manager.findOneByOrFail(MarketplaceListingVersionEntity, { id: submission.listingVersionId });
      listing.status = 'published';
      listing.publishedAt = new Date();
      listing.objectKey = submission.immutableObjectKey;
      submission.publicationRef = commitSha;
      submission.status = 'published';
      submission.error = null;
      await manager.save(listing);
      return manager.save(submission);
    });
  }

  async createTicket(tenantId: string, listingVersionId: string) {
    const listing = await this.marketplace.requirePackageAccess(tenantId, listingVersionId);
    if (!listing.objectKey) throw new ConflictException('Package artifact is not available');
    const token = randomBytes(32).toString('base64url');
    const ticket = await this.dataSource.getRepository(MarketplaceDownloadTicketEntity).save({
      id: randomUUID(),
      tenantId,
      listingVersionId,
      digest: listing.digest,
      objectKey: listing.objectKey,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 5 * 60_000),
      consumedAt: null,
      completedAt: null,
    });
    return {
      ticketId: ticket.id,
      token,
      digest: ticket.digest,
      expiresAt: ticket.expiresAt,
    };
  }

  async redeemTicket(tenantId: string, token: string) {
    const hash = createHash('sha256').update(token).digest('hex');
    return this.dataSource.transaction(async (manager) => {
      const ticket = await manager.findOne(MarketplaceDownloadTicketEntity, {
        where: { tokenHash: hash },
      });
      if (!ticket || ticket.tenantId !== tenantId) throw new ForbiddenException('Invalid download ticket');
      if (ticket.consumedAt || ticket.expiresAt <= new Date()) throw new ForbiddenException('Download ticket is expired or already used');
      // An issued ticket is not a durable entitlement: refund or moderation may revoke access.
      const listing = await this.marketplace.requirePackageAccess(tenantId, ticket.listingVersionId, manager);
      if (listing.digest !== ticket.digest || listing.objectKey !== ticket.objectKey)
        throw new ForbiddenException('Package identity changed after ticket issuance');
      ticket.consumedAt = new Date();
      await manager.save(ticket);
      return {
        url: await this.storage.createDownloadUrl(ticket.objectKey, 5 * 60),
        digest: ticket.digest,
        expiresInSeconds: 5 * 60,
      };
    });
  }

  async completeTicket(tenantId: string, ticketId: string) {
    const repo = this.dataSource.getRepository(MarketplaceDownloadTicketEntity);
    const ticket = await repo.findOneBy({ id: ticketId, tenantId });
    if (!ticket || !ticket.consumedAt) throw new ForbiddenException('Download ticket was not redeemed');
    if (!ticket.completedAt) {
      ticket.completedAt = new Date();
      await repo.save(ticket);
    }
    return { completed: true, digest: ticket.digest };
  }
}
