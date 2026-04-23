import { z } from 'zod';

export class ToolDtoHelper {
  static QueryToolByIdInput = z.string();
}

export type QueryToolByIdInput = z.infer<typeof ToolDtoHelper.QueryToolByIdInput>;

export const QueryToolByIdInput = ToolDtoHelper.QueryToolByIdInput;
