export type ToolDefinition = {
  name: string;
  description: string;
  group: string;
  parametersSchema: any;
  execute?: (args: any) => Promise<any>;
};
