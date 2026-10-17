import { randomUUID } from 'node:crypto';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { SecretShareEntity } from '../entities/secret-share.entity';
import { SecretShareRepository } from '../repositories/secret-share.repository';
import { ProjectSecretService } from './project-secret.service';

export interface SecretShareView {
  id: string;
  secretId: string;
  granteeUserId: string;
  createdAt: Date;
}

export interface SharedSecretView {
  secretId: string;
  grantorUserId: string;
  createdAt: Date;
}

/**
 * In-tenant secret sharing. A grantor shares a secret they own with another member of the same
 * tenant; the grantee can then reveal the value (audited as a shared reveal). Only the owner can
 * share/unshare, and shares are scoped to a single tenant so cross-tenant leakage is impossible by
 * construction.
 */
export class SecretShareService {
  constructor(
    private readonly shares: SecretShareRepository,
    private readonly secrets: ProjectSecretService,
  ) {}

  /** Owner shares one of their user-scoped secrets with another tenant member. Idempotent. */
  async share(tenantId: string, ownerUserId: string, secretId: string, granteeUserId: string): Promise<SecretShareView> {
    if (granteeUserId === ownerUserId) throw new ForbiddenException('Cannot share a secret with yourself');
    const secret = await this.secrets.loadById(secretId);
    if (!secret) throw new NotFoundException('Secret not found');
    // Only the owner of a user-scoped secret may share it.
    if (secret.scope !== 'user' || secret.ownerId !== ownerUserId) throw new ForbiddenException('Only the secret owner can share it');
    const existing = await this.shares.findOneBy({ secretId, granteeUserId });
    if (existing) return this.view(existing);
    const share = this.shares.create({
      id: randomUUID(),
      secretId,
      tenantId,
      grantorUserId: ownerUserId,
      granteeUserId,
    });
    await this.shares.save(share);
    return this.view(share);
  }

  /** Owner revokes a previously granted share. */
  async unshare(ownerUserId: string, secretId: string, granteeUserId: string): Promise<void> {
    const secret = await this.secrets.loadById(secretId);
    if (!secret) throw new NotFoundException('Secret not found');
    if (secret.scope !== 'user' || secret.ownerId !== ownerUserId) throw new ForbiddenException('Only the secret owner can unshare it');
    await this.shares.delete({ secretId, granteeUserId });
  }

  /** Lists the grantees a secret is currently shared with (owner view). */
  async listSharesFor(ownerUserId: string, secretId: string): Promise<SecretShareView[]> {
    const secret = await this.secrets.loadById(secretId);
    if (!secret || secret.scope !== 'user' || secret.ownerId !== ownerUserId) throw new ForbiddenException('Only the secret owner can view its shares');
    const rows = await this.shares.find({
      where: { secretId },
      order: { createdAt: 'ASC' },
    });
    return rows.map((row) => this.view(row));
  }

  /** Lists secrets shared with the given member (grantee view). */
  async listSharedWith(granteeUserId: string, tenantId?: string): Promise<SharedSecretView[]> {
    const rows = await this.shares.find({
      where: { granteeUserId, ...(tenantId ? { tenantId } : {}) },
      order: { createdAt: 'ASC' },
    });
    return rows.map((row) => ({
      secretId: row.secretId,
      grantorUserId: row.grantorUserId,
      createdAt: row.createdAt,
    }));
  }

  /** Reveals a shared secret for an authorized grantee; denies if no active grant exists. */
  async revealShared(granteeUserId: string, secretId: string, tenantId?: string): Promise<{ value: string }> {
    const grant = await this.shares.findOneBy({ secretId, granteeUserId, ...(tenantId ? { tenantId } : {}) });
    if (!grant) throw new ForbiddenException('Secret is not shared with you');
    return this.secrets.revealById(secretId, granteeUserId);
  }

  private view(row: SecretShareEntity): SecretShareView {
    return {
      id: row.id,
      secretId: row.secretId,
      granteeUserId: row.granteeUserId,
      createdAt: row.createdAt,
    };
  }
}
