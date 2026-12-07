import { BadRequestException, Injectable } from '@nestjs/common';

export interface FeePolicySnapshot {
  code: string;
  version: number;
  basisPoints: number;
  minimumMinor: number;
}

@Injectable()
export class MarketplaceEconomicsService {
  calculate(grossMinor: number, policy: FeePolicySnapshot) {
    if (!Number.isSafeInteger(grossMinor) || grossMinor < 0) throw new BadRequestException('Price must be a non-negative minor-unit integer');
    if (!Number.isInteger(policy.basisPoints) || policy.basisPoints < 0 || policy.basisPoints > 10_000)
      throw new BadRequestException('Invalid fee basis points');
    const percentage = Math.round((grossMinor * policy.basisPoints) / 10_000);
    const platformFeeMinor = grossMinor === 0 ? 0 : Math.min(grossMinor, Math.max(percentage, policy.minimumMinor));
    return { grossMinor, platformFeeMinor, sellerPayableMinor: grossMinor - platformFeeMinor };
  }

  balanced(entries: Array<{ direction: 'debit' | 'credit'; amountMinor: number }>) {
    return entries.reduce((sum, entry) => sum + (entry.direction === 'debit' ? entry.amountMinor : -entry.amountMinor), 0) === 0;
  }
}
