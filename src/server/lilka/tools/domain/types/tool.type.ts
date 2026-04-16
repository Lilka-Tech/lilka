/**
 * JSONSchema-ish description of a tool's parameters. Authored as a plain
 * object by each tool provider and validated at runtime via Ajv (in the
 * discovery service) or bridged to Zod (in the Vercel AI SDK adapter).
 */
export type ToolParametersSchema = Record<string, unknown>;

export type ToolDefinition = {
  name: string;
  description: string;
  group: string;
  parametersSchema: ToolParametersSchema;
  // Each tool defines its own input shape; the args bag is untyped because
  // validation is performed separately via JSONSchema + Ajv.
  // biome-ignore lint/suspicious/noExplicitAny: Runtime-validated via JSONSchema
  execute?: (args: any) => Promise<unknown>;
};
