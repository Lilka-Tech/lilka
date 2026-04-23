import { z } from 'zod';

export class ToolGroupDtoHelper {
  static QueryToolGroupBySlugInput = z.string();
}

export type QueryToolGroupBySlugInput = z.infer<typeof ToolGroupDtoHelper.QueryToolGroupBySlugInput>;

export const QueryToolGroupBySlugInput = ToolGroupDtoHelper.QueryToolGroupBySlugInput;
