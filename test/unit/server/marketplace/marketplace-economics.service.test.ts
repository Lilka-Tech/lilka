import { describe, expect, it } from 'bun:test';
import { BadRequestException } from '@nestjs/common';
import { MarketplaceEconomicsService } from '@server/marketplace/marketplace/domain/services/marketplace-economics.service';

describe('MarketplaceEconomicsService', () => {
  const service = new MarketplaceEconomicsService();
  it('snapshots percentage economics in minor units', () => {
    expect(service.calculate(1_999, { code: 'standard', version: 1, basisPoints: 1500, minimumMinor: 0 })).toEqual({
      grossMinor: 1_999,
      platformFeeMinor: 300,
      sellerPayableMinor: 1_699,
    });
  });
  it('applies a minimum without exceeding gross and keeps free listings free', () => {
    expect(service.calculate(25, { code: 'standard', version: 1, basisPoints: 1000, minimumMinor: 50 }).platformFeeMinor).toBe(25);
    expect(service.calculate(0, { code: 'standard', version: 1, basisPoints: 1000, minimumMinor: 50 }).platformFeeMinor).toBe(0);
  });
  it('rejects principal currency units and invalid policy shapes', () => {
    expect(() => service.calculate(1.5, { code: 'x', version: 1, basisPoints: 100, minimumMinor: 0 })).toThrow(BadRequestException);
    expect(() => service.calculate(100, { code: 'x', version: 1, basisPoints: 10_001, minimumMinor: 0 })).toThrow(BadRequestException);
  });
  it('detects balanced ledger entries', () => {
    expect(
      service.balanced([
        { direction: 'debit', amountMinor: 100 },
        { direction: 'credit', amountMinor: 85 },
        { direction: 'credit', amountMinor: 15 },
      ]),
    ).toBe(true);
  });
});
