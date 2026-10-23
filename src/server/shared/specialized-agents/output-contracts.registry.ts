import { z } from 'zod';
import { ContextCompressionV1Schema } from './context-compression.contract';

export type OutputContractKey = `${string}/v${number}`;

export const OUTPUT_CONTRACT_IDS = {
  contextCompression: 'context-compression',
  documentSummary: 'document-summary',
  documentExtraction: 'document-extraction',
  textClassification: 'text-classification',
  typedDecisions: 'typed-decisions',
  optimizationReport: 'optimization-report',
} as const;

/** Catalog ids/versions from spec §3.3 with structural validators where defined in-repo. */
export const REGISTERED_OUTPUT_CONTRACTS = [
  { id: OUTPUT_CONTRACT_IDS.contextCompression, version: 1, envelopeKind: 'context-compression/v1' as const },
  { id: OUTPUT_CONTRACT_IDS.documentSummary, version: 1, envelopeKind: 'document-summary/v1' as const },
  { id: OUTPUT_CONTRACT_IDS.documentExtraction, version: 1, envelopeKind: 'document-extraction/v1' as const },
  { id: OUTPUT_CONTRACT_IDS.textClassification, version: 1, envelopeKind: 'text-classification/v1' as const },
  { id: OUTPUT_CONTRACT_IDS.typedDecisions, version: 1, envelopeKind: 'typed-decisions/v1' as const },
  { id: OUTPUT_CONTRACT_IDS.optimizationReport, version: 1, envelopeKind: 'optimization-report/v1' as const },
] as const;

export function outputContractKey(id: string, version: number): OutputContractKey {
  return `${id}/v${version}` as OutputContractKey;
}

export function outputContractSchema(key: OutputContractKey): z.ZodTypeAny | undefined {
  return OUTPUT_CONTRACT_SCHEMAS[key];
}

const DocumentRefSchema = z
  .object({
    kind: z.string().min(1).max(64),
    ref: z.string().min(1).max(512),
    label: z.string().max(256).optional(),
  })
  .strict();

export const DocumentSummaryV1Schema = z
  .object({
    kind: z.literal('document-summary/v1'),
    summary: z.string().trim().min(1).max(120_000),
    warnings: z.array(z.string().max(1024)).max(32).optional(),
    sourceReferences: z.array(DocumentRefSchema).max(64).optional(),
  })
  .strict();

export const DocumentExtractionV1Schema = z
  .object({
    kind: z.literal('document-extraction/v1'),
    fields: z.record(z.string(), z.unknown()),
    evidence: z
      .array(
        z
          .object({
            field: z.string().min(1).max(128),
            sourceRef: z.string().min(1).max(512),
            span: z.string().max(256).optional(),
            verified: z.boolean().optional(),
          })
          .strict(),
      )
      .max(256)
      .optional(),
  })
  .strict();

export const TextClassificationV1Schema = z
  .object({
    kind: z.literal('text-classification/v1'),
    mode: z.enum(['single', 'multi']),
    labels: z.array(
      z
        .object({
          id: z.string().min(1).max(128),
          score: z.number().min(0).max(1).optional(),
          selected: z.boolean().optional(),
        })
        .strict(),
    ),
    interpretation: z.string().max(4096).optional(),
  })
  .strict();

export const TypedDecisionsV1Schema = z
  .object({
    kind: z.literal('typed-decisions/v1'),
    answers: z.array(
      z
        .object({
          questionId: z.string().min(1).max(128),
          type: z.enum(['choice', 'noul', 'score']),
          value: z.unknown(),
        })
        .strict(),
    ),
  })
  .strict();

export const OptimizationReportV1Schema = z
  .object({
    kind: z.literal('optimization-report/v1'),
    findings: z.array(z.string().max(4096)).max(128),
    evidence: z.array(z.string().max(4096)).max(128).optional(),
    proposals: z.array(z.string().max(8192)).max(64).optional(),
    uncertainty: z.string().max(4096).optional(),
  })
  .strict();

const OUTPUT_CONTRACT_SCHEMAS: Partial<Record<OutputContractKey, z.ZodTypeAny>> = {
  'context-compression/v1': ContextCompressionV1Schema,
  'document-summary/v1': DocumentSummaryV1Schema,
  'document-extraction/v1': DocumentExtractionV1Schema,
  'text-classification/v1': TextClassificationV1Schema,
  'typed-decisions/v1': TypedDecisionsV1Schema,
  'optimization-report/v1': OptimizationReportV1Schema,
};

export function validateRegisteredOutputEnvelope(contract: { id: string; version: number }, payload: unknown): { ok: true } | { ok: false; message: string } {
  const key = outputContractKey(contract.id, contract.version);
  const schema = OUTPUT_CONTRACT_SCHEMAS[key];
  if (!schema) return { ok: false, message: `Unknown output contract: ${key}` };
  const parsed = schema.safeParse(payload);
  return parsed.success ? { ok: true } : { ok: false, message: 'Envelope failed structural validation' };
}
