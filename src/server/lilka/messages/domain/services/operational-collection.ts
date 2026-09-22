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
  const declared = parsed.success ? declaredCollection(observationId, value, parsed.data) : null;
  return declared ?? rawCollection(observationId, value, record);
}

function declaredCollection(
  observationId: string,
  value: unknown,
  declaration: z.infer<typeof Declaration>,
): Extract<OperationalOutcomeV2, { kind: 'collection' }> | null {
  const rows = readPath(value, declaration.path);
  if (!isRecordArray(rows)) return null;
  const presentation = declaration.presentation;
  const fields = [...new Set(presentation.kind === 'table' ? presentation.columns.map(({ key }) => key) : presentation.fields)];
  return {
    kind: 'collection',
    id: `collection:${observationId}`,
    sourceObservationId: observationId,
    presentation,
    rows: rows.slice(0, 200).map((row) => Object.fromEntries(fields.filter((key) => Object.hasOwn(row, key)).map((key) => [key, row[key]]))),
  };
}

function readPath(value: unknown, path: string): unknown {
  let current = value;
  for (const key of path.split('.').filter(Boolean)) {
    if (!current || typeof current !== 'object' || !Object.hasOwn(current, key)) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function isRecordArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every((row) => Boolean(row) && typeof row === 'object' && !Array.isArray(row));
}

function rawCollection(observationId: string, value: unknown, record?: Record<string, unknown>): Extract<OperationalOutcomeV2, { kind: 'collection' }> | null {
  if (!Array.isArray(value) && !Object.values(record ?? {}).some(Array.isArray)) return null;
  return {
    kind: 'collection',
    id: `collection:${observationId}`,
    sourceObservationId: observationId,
    presentation: { kind: 'raw' },
    raw: value,
  };
}
