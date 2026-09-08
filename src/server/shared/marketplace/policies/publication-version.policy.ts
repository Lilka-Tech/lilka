import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

export const MarketplaceVersionSchema = z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'Use a semantic version such as 1.0.0');

/** A listing and its manifest must identify the same immutable artifact version. */
export function resolvePublicationVersion(version?: string | null, manifest?: Record<string, unknown>): string | null {
  const declared = manifest?.version ?? manifest?.semver;
  const canonical = version ?? (typeof declared === 'string' ? declared : null);
  if (canonical === null) return null; // Legacy unversioned artifacts retain their identity.
  if (!MarketplaceVersionSchema.safeParse(canonical).success) throw new BadRequestException('Invalid publication version');
  if (declared !== undefined && declared !== canonical) throw new BadRequestException('Publication version differs from manifest version');
  return canonical;
}
