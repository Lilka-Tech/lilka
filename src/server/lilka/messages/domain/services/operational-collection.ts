import { z } from 'zod';
import type { OperationalOutcomeV2 } from '@/server/shared/types/operational-result';

const Declaration = z.object({
  path: z.string().default(''),
  presentation: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('table'),
      columns: z
        .array(z.object({ key: z.string(), label: z.string() }))
        .min(1)
        .max(20),
    }),
    z.object({
      kind: z.enum(['list', 'cards']),
      fields: z.array(z.string()).min(1).max(20),
    }),
  ]),
});

/** Presentation is data only; it neither creates capabilities nor evaluates paths/code. */
export function projectOperationalCollection(
  observationId: string,
  value: unknown,
  declaration?: unknown,
): Extract<OperationalOutcomeV2, { kind: 'collection' }> | null {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
  const metadata = record?._meta as Record<string, unknown> | undefined;
  const parsed = Declaration.safeParse(declaration ?? metadata?.['lilka/presentation']);
  if (parsed.success) {
    let rows: unknown = value;
    for (const key of parsed.data.path.split('.').filter(Boolean))
      rows = rows && typeof rows === 'object' && Object.hasOwn(rows, key) ? (rows as Record<string, unknown>)[key] : undefined;
    if (Array.isArray(rows) && rows.every((row) => row && typeof row === 'object' && !Array.isArray(row))) {
      const presentation = parsed.data.presentation;
      const fields = [...new Set(presentation.kind === 'table' ? presentation.columns.map(({ key }) => key) : presentation.fields)];
      return {
        kind: 'collection',
        id: `collection:${observationId}`,
        sourceObservationId: observationId,
        presentation,
        rows: rows.slice(0, 200).map((row) => Object.fromEntries(fields.filter((key) => Object.hasOwn(row, key)).map((key) => [key, row[key]]))),
      };
    }
  }
  if (Array.isArray(value) || (record && Object.values(record).some(Array.isArray)))
    return {
      kind: 'collection',
      id: `collection:${observationId}`,
      sourceObservationId: observationId,
      presentation: { kind: 'raw' },
      raw: value,
    };
  return null;
}
