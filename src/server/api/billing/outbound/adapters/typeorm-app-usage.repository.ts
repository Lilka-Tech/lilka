import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppUsageRepository } from '../../domain/repositories/app-usage.repository';

@Injectable()
export class TypeOrmAppUsageRepository extends AppUsageRepository {
  constructor(private readonly db: DataSource) {
    super();
  }

  async totals(tenantId: string, appId: string, from: Date, to: Date) {
    const [totals] = await this.db.query(
      `SELECT COALESCE(SUM(u.quantity) FILTER (WHERE u.metric='input_tokens'),0)::text AS "inputTokens",
              COALESCE(SUM(u.quantity) FILTER (WHERE u.metric='output_tokens'),0)::text AS "outputTokens"
         FROM billing_usage_event u JOIN cloud_app_run ar ON ar."runId"=u."runId" AND ar."tenantId"=u."tenantId"
        WHERE ar."tenantId"=$1 AND ar."appId"=$2 AND u."occurredAt">=$3 AND u."occurredAt"<$4
          AND u.metric IN ('input_tokens','output_tokens')`,
      [tenantId, appId, from, to],
    );
    return totals;
  }
}
