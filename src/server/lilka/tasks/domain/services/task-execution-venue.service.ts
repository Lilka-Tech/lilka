import { BadRequestException, Injectable } from '@nestjs/common';
import type { CreateTaskInput } from '../types/task.types';

type AgencyCloudSettings = {
  cloudEnabled: boolean;
};

@Injectable()
export class TaskExecutionVenueService {
  resolve(input: CreateTaskInput, agency: AgencyCloudSettings): 'local' | 'cloud' {
    if (input.executionVenue === 'local') return 'local';

    if (input.executionVenue === 'cloud') {
      if (!agency.cloudEnabled) {
        throw new BadRequestException('Agency is not configured for cloud execution');
      }
      this.assertPlatformAuth(input);
      return 'cloud';
    }

    if (agency.cloudEnabled && input.platformAuth?.accessToken && input.platformAuth.tenantId) {
      return 'cloud';
    }

    return 'local';
  }

  private assertPlatformAuth(input: CreateTaskInput): void {
    if (!input.platformAuth?.accessToken?.trim() || !input.platformAuth.tenantId?.trim()) {
      throw new BadRequestException('Platform authentication is required for cloud execution');
    }
  }
}
