import { Injectable, NotFoundException } from '@nestjs/common';
import { type CreatedProjectInvite, CreateProjectInviteUseCase } from './create-project-invite.use-case';
import { RevokeProjectInviteUseCase } from './revoke-project-invite.use-case';

/** Replaces a disclosed password: the previous invite is revoked before a new secret is revealed. */
@Injectable()
export class RotateProjectInviteUseCase {
  constructor(
    private readonly revokeInvite: RevokeProjectInviteUseCase,
    private readonly createInvite: CreateProjectInviteUseCase,
  ) {}

  async execute(ownerId: string, projectId: string, inviteId: string, tenantId?: string): Promise<CreatedProjectInvite> {
    try {
      await this.revokeInvite.execute(ownerId, projectId, inviteId, tenantId);
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw error;
    }
    return this.createInvite.execute(ownerId, projectId, new Date(), tenantId);
  }
}
