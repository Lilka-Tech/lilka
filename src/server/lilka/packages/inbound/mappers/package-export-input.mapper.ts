import type { QueryExportInputType } from '../dtos/package.dto';

export function normalizeExportInput(input: QueryExportInputType): { id: string; semver: string | undefined } {
  if (typeof input === 'string') return { id: input, semver: undefined };
  return { id: input.id, semver: input.semver };
}
