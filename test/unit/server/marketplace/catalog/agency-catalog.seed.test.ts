import { describe, expect, it } from 'bun:test';
import { MARKETPLACE_SEED_AGENCY_PACKAGES } from '@/server/api/agency-catalog/outbound/seed/data/marketplace-seed-packages';
import { LilkaPackageSchema } from '@/server/lilka/packages/domain/types/package.types';

describe('marketplace seed packages', () => {
  it('validates seeded agent and agency packages', () => {
    for (const item of MARKETPLACE_SEED_AGENCY_PACKAGES) {
      expect(LilkaPackageSchema.safeParse(item.packageJson).success).toBe(true);
    }
  });
});
