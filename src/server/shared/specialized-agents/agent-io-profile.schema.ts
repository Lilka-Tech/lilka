import { z } from 'zod';

export const OutputContractRefSchema = z
  .object({
    id: z.string().min(1).max(128),
    version: z.number().int().min(1).max(999),
  })
  .strict();

export type ResponseMappingOp =
  | { op: 'path'; path: string }
  | { op: 'literal'; value?: unknown }
  | { op: 'object'; fields: Record<string, ResponseMappingOp> }
  | { op: 'parseJson'; inner: ResponseMappingOp };

export const ResponseMappingOpSchema: z.ZodType<ResponseMappingOp> = z.lazy(() =>
  z.discriminatedUnion('op', [
    z.object({ op: z.literal('path'), path: z.string().min(1).max(512) }).strict(),
    z.object({ op: z.literal('literal'), value: z.unknown() }).strict(),
    z
      .object({
        op: z.literal('object'),
        fields: z.record(z.string().min(1).max(128), ResponseMappingOpSchema),
      })
      .strict(),
    z
      .object({
        op: z.literal('parseJson'),
        inner: ResponseMappingOpSchema,
      })
      .strict(),
  ]),
);

/**
 * Where the agent's typed response comes from. `tool.result` selects the result of a tool referenced
 * logically (`toolRef`) within the same run; it never picks "the last" result when several are eligible.
 */
export const ResponseSourceSchema = z
  .object({
    kind: z.enum(['assistant.content', 'tool.result']),
    toolRef: z.string().min(1).max(256).optional(),
    match: z.enum(['same-run', 'same-run-and-input-digest']).optional(),
    ambiguity: z.literal('reject').optional(),
  })
  .strict()
  .superRefine((source, ctx) => {
    if (source.kind === 'tool.result' && !source.toolRef) {
      ctx.addIssue({ code: 'custom', path: ['toolRef'], message: 'RESPONSE_SOURCE_TOOL_REF_REQUIRED' });
    }
    if (source.kind === 'assistant.content' && (source.toolRef || source.match || source.ambiguity)) {
      ctx.addIssue({ code: 'custom', path: ['toolRef'], message: 'RESPONSE_SOURCE_TOOL_FIELDS_UNSUPPORTED' });
    }
  });

/** Logical integration requirement. Never carries credentials; bindings stay local. */
export const IntegrationRequirementSchema = z
  .object({
    kind: z.enum(['tool', 'model']),
    ref: z.string().min(1).max(256),
    description: z.string().max(1024).optional(),
  })
  .strict();

export const AgentIoProfileSchema = z
  .object({
    version: z.number().int().min(1).max(999),
    inputSchema: z.record(z.string(), z.unknown()).optional(),
    outputContract: OutputContractRefSchema.optional(),
    response: z
      .object({
        source: ResponseSourceSchema,
        decode: z.enum(['text', 'json']).optional(),
        data: ResponseMappingOpSchema,
      })
      .strict()
      .optional(),
    integrationRequirements: z.array(IntegrationRequirementSchema).max(32).optional(),
  })
  .strict();

export const NullableAgentIoProfileSchema = AgentIoProfileSchema.nullable().optional();

export type AgentIoProfile = z.infer<typeof AgentIoProfileSchema>;
export type ResponseSource = z.infer<typeof ResponseSourceSchema>;
export type IntegrationRequirement = z.infer<typeof IntegrationRequirementSchema>;
