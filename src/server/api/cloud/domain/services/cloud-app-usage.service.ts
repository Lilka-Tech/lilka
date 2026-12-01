import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AppUsageRepository } from '@/server/api/billing/domain/repositories/app-usage.repository';
import { CloudProjectMembershipContract } from '../contracts/cloud-project-access.contract';
import { CloudAppRevisionRepository } from '../repositories/cloud-app-revision.repository';

@Injectable()
export class CloudAppUsageService {
  constructor(
    private readonly apps: CloudAppRevisionRepository,
    private readonly usage: AppUsageRepository,
    private readonly membership: CloudProjectMembershipContract,
  ) {}

  async totals(tenantId: string, userId: string, appId: string, from: Date, to: Date) {
    if (from >= to) throw new BadRequestException('Usage period start must precede its end');
    const project = await this.apps.projectForApp(tenantId, appId);
    if (!project) throw new NotFoundException('Cloud app not found');
    await this.membership.require(userId, project, 'project:read', tenantId);
    return this.usage.totals(tenantId, appId, from, to);
  }
}
