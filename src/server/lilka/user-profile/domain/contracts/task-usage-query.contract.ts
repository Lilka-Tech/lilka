import { Injectable } from '@nestjs/common';

export interface TaskUsageRow {
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
  status: string;
}

@Injectable()
export abstract class TaskUsageQueryContract {
  abstract findUsageInPeriod(userProfileId: string, periodStart: Date, periodEnd: Date): Promise<TaskUsageRow[]>;
}
