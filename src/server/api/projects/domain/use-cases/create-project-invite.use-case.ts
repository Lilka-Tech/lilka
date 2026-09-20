import { createHash, randomBytes } from 'node:crypto';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { ProjectInviteEntity } from '../entities/project-invite.entity';
import { ProjectRepository } from '../repositories/project.repository';

export const PROJECT_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type CreatedProjectInvite = { invite: ProjectInviteEntity; token: string };
export const hashProjectInviteToken = (token: string): string => createHash('sha256').update(token).digest('hex');

@Injectable()
export class CreateProjectInviteUseCase {
  constructor(
    @InjectPinoLogger(CreateProjectInviteUseCase.name) private readonly logger: PinoLogger,
    private readonly repository: ProjectRepository,
  ) {}

  async execute(ownerId: string, projectId: string, now = new Date(), tenantId?: string): Promise<CreatedProjectInvite> {
    const project = await this.repository.findById(projectId, tenantId);
    if (!project) throw new NotFoundException('Project not found');
    if (project.ownerId !== ownerId) throw new ForbiddenException('Only the owner can manage project invites');
    if (project.visibility !== 'shared') throw new ForbiddenException('Private projects cannot create invites');

    const token = randomBytes(32).toString('base64url');
    const invite = await this.repository.createInvite({
      projectId,
      createdById: ownerId,
      role: 'non_manager',
      tokenHash: hashProjectInviteToken(token),
      expiresAt: new Date(now.getTime() + PROJECT_INVITE_TTL_MS),
      revokedAt: null,
    });
    this.logger.info(`Created invite id=${invite.id} project=${projectId}`);
    return { invite, token };
  }
}
