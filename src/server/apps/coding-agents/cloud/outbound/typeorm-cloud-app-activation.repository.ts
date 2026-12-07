import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { CloudAppActivationRepository } from '../domain/repositories/cloud-app-activation.repository';

type AppPolicy = { approverIds: string[]; approvalPolicyVersion: number; activeRevisionId: string | null };

@Injectable()
export class TypeOrmCloudAppActivationRepository extends CloudAppActivationRepository {
  constructor(private readonly data: DataSource) {
    super();
  }

  async setPolicy(tenantId: string, appId: string, actorId: string, approverIds: string[]) {
    await this.data.transaction(async (manager) => {
      const app = await this.lockApp(manager, tenantId, appId);
      const approvers = [...new Set(approverIds)].sort();
      if (JSON.stringify(approvers) === JSON.stringify([...app.approverIds].sort())) return;
      const members = await manager.query(
        `SELECT "userId" FROM api_tenant_member WHERE "tenantId"=$1 AND "userId"=ANY($2::uuid[]) AND role IN ('owner','admin','member')`,
        [tenantId, approvers],
      );
      if (members.length !== approvers.length) throw new BadRequestException('Approvers must be eligible members of this tenant');
      const version = app.approvalPolicyVersion + 1;
      await manager.query('UPDATE cloud_app SET "approverIds"=$3,"approvalPolicyVersion"=$4 WHERE "tenantId"=$1 AND id=$2', [
        tenantId,
        appId,
        approvers,
        version,
      ]);
      await this.audit(manager, tenantId, actorId, 'cloud_app.policy_updated', { appId, policyVersion: version, approverIds: approvers });
    });
  }

  async approve(tenantId: string, appId: string, revisionId: string, actorId: string) {
    await this.data.transaction(async (manager) => {
      const app = await this.lockApp(manager, tenantId, appId);
      await this.requireRevision(manager, tenantId, appId, revisionId);
      if (!app.approverIds.includes(actorId)) throw new ForbiddenException('User is not an approver for this app');
      const [member] = await manager.query(
        `SELECT 1 FROM api_tenant_member WHERE "tenantId"=$1 AND "userId"=$2 AND role IN ('owner','admin','member') FOR SHARE`,
        [tenantId, actorId],
      );
      if (!member) throw new ForbiddenException('User is not an eligible tenant member');
      const [approval] = await manager.query(
        `INSERT INTO cloud_app_revision_approval ("tenantId","appId","revisionId","policyVersion","approvedBy")
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING "approvedAt"`,
        [tenantId, appId, revisionId, app.approvalPolicyVersion, actorId],
      );
      if (approval)
        await this.audit(manager, tenantId, actorId, 'cloud_app.revision_approved', { appId, revisionId, policyVersion: app.approvalPolicyVersion });
    });
  }

  async activate(tenantId: string, appId: string, revisionId: string, actorId: string) {
    await this.data.transaction(async (manager) => {
      const app = await this.lockApp(manager, tenantId, appId);
      await this.requireRevision(manager, tenantId, appId, revisionId);
      if (app.activeRevisionId === revisionId) return;
      const [approval] = await manager.query(
        `SELECT a."approvedBy", a."approvedAt" FROM cloud_app_revision_approval a JOIN api_tenant_member m
           ON m."tenantId"=a."tenantId" AND m."userId"=a."approvedBy"
          WHERE a."tenantId"=$1 AND a."appId"=$2 AND a."revisionId"=$3 AND a."policyVersion"=$4
            AND a."approvedBy"=ANY($5::uuid[]) AND m.role IN ('owner','admin','member')
          ORDER BY a."approvedAt" LIMIT 1 FOR SHARE OF m`,
        [tenantId, appId, revisionId, app.approvalPolicyVersion, app.approverIds],
      );
      if (!approval) throw new ConflictException('This app revision requires approval under the current policy');
      await manager.query('UPDATE cloud_app SET "activeRevisionId"=$3 WHERE "tenantId"=$1 AND id=$2', [tenantId, appId, revisionId]);
      await this.audit(manager, tenantId, actorId, 'cloud_app.revision_activated', {
        appId,
        revisionId,
        previousRevisionId: app.activeRevisionId,
        approvedBy: approval.approvedBy,
        approvedAt: approval.approvedAt,
      });
    });
  }

  private async lockApp(manager: EntityManager, tenantId: string, appId: string): Promise<AppPolicy> {
    const [app] = await manager.query(
      'SELECT "approverIds","approvalPolicyVersion","activeRevisionId" FROM cloud_app WHERE "tenantId"=$1 AND id=$2 FOR UPDATE',
      [tenantId, appId],
    );
    if (!app) throw new NotFoundException('Cloud app not found');
    return app;
  }

  private async requireRevision(manager: EntityManager, tenantId: string, appId: string, revisionId: string) {
    const [revision] = await manager.query('SELECT id FROM cloud_app_revision WHERE "tenantId"=$1 AND "appId"=$2 AND id=$3', [tenantId, appId, revisionId]);
    if (!revision) throw new NotFoundException('Cloud app revision not found');
  }

  private async audit(manager: EntityManager, tenantId: string, actorId: string, action: string, details: Record<string, unknown>) {
    await manager.query('INSERT INTO cloud_audit_event ("tenantId","correlationId","actorId",action,details) VALUES ($1,$2,$3,$4,$5)', [
      tenantId,
      randomUUID(),
      actorId,
      action,
      details,
    ]);
  }
}
