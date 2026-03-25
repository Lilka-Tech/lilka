export type ToolDefinition = {
  name: string;
  description: string;
  parametersSchema: any;
  execute?: (args: any) => Promise<any>;
};
