import { Injectable } from '@nestjs/common';
import type { TaskUsageRow } from '../dtos/user-profile.dto';

@Injectable()
export abstract class TaskUsageQueryContract {
  abstract findUsageInPeriod(userProfileId: string, periodStart: Date, periodEnd: Date): Promise<TaskUsageRow[]>;
}
