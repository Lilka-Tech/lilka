export type ToolParametersSchema = Record<string, unknown>;

export type ToolDefinition = {
  name: string;
  description: string;
  group: string;
  parametersSchema: ToolParametersSchema;
  // biome-ignore lint/suspicious/noExplicitAny: Runtime-validated via JSONSchema
  execute?: (args: any) => Promise<unknown>;
};
