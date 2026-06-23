import { describe, expect, it } from 'bun:test';
import { z } from 'zod';
import { MARKETPLACE_SEED_AGENCY_PACKAGES } from '@/server/api/agency-catalog/outbound/seed/data/marketplace-seed-packages';

const MarketplacePackageSchema = z
  .object({
    manifestVersion: z.string(),
    semver: z.string(),
    type: z.enum(['agent', 'agency', 'skill', 'mcp']),
    entrypoint: z.object({
      kind: z.string(),
      name: z.string(),
    }),
    exportedAt: z.coerce.date(),
  })
  .passthrough();

describe('marketplace seed packages', () => {
  it('validates seeded agent and agency packages', () => {
    for (const item of MARKETPLACE_SEED_AGENCY_PACKAGES) {
      expect(MarketplacePackageSchema.safeParse(item.packageJson).success).toBe(true);
    }
  });
});
