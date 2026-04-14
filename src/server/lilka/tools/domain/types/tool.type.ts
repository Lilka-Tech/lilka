/**
 * JSONSchema-ish description of a tool's parameters. Authored as a plain
 * object by each tool provider and validated at runtime via Ajv (in the
 * discovery service) or bridged to Zod (in the Vercel AI SDK adapter).
 *
 * The shape is intentionally permissive: it's a structural alias for a
 * JSONSchema node. We use `any` here rather than `Record<string, unknown>`
 * so consumers — including unit tests — can access nested fields like
 * `schema.properties.url.type` without ceremony, while still communicating
 * that the field is a parameters schema (not an arbitrary bag).
 */
export type ToolParametersSchema = Record<string, any>;

export type ToolDefinition = {
  name: string;
  description: string;
  group: string;
  parametersSchema: ToolParametersSchema;
  // Tool providers destructure args locally with their own typed annotations;
  // the args bag itself is untyped because each tool shape differs and
  // validation is performed separately via the JSONSchema + Ajv.
  execute?: (args: any) => Promise<unknown>;
};
