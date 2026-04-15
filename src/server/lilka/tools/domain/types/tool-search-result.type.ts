import type { ToolParametersSchema } from './tool.type';

export type ToolSearchResult = {
  name: string;
  description: string;
  parameters?: ToolParametersSchema;
};
