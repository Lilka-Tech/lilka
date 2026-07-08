import { Injectable } from '@nestjs/common';
import type { AppleIntelligenceStatusResponse } from '../../inbound/dtos/apple-intelligence.dto';
import { ApfelAvailabilityGuard } from '../services/apfel-availability-guard.service';
import { ApfelProcessManager } from '../services/apfel-process-manager.service';

@Injectable()
export class QueryAppleIntelligenceStatusUseCase {
  constructor(
    private readonly availabilityGuard: ApfelAvailabilityGuard,
    private readonly processManager: ApfelProcessManager,
  ) {}

  async execute(): Promise<AppleIntelligenceStatusResponse> {
    const platformSupported = process.platform === 'darwin';
    const available = platformSupported && (await this.availabilityGuard.isAvailable());

    return {
      platformSupported,
      available,
      baseUrl: available ? this.processManager.getBaseUrl() : null,
    };
  }
}
