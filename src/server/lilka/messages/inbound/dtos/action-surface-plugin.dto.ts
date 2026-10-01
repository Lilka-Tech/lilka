import { z } from 'zod';

export const ActionSurfacePluginCatalogItemSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  description: z.string(),
  kind: z.enum(['native', 'extension']),
  defaultEnabled: z.boolean(),
});

export const ActionSurfacePluginCatalogSchema = z.array(ActionSurfacePluginCatalogItemSchema);

export type ActionSurfacePluginCatalogItem = z.infer<typeof ActionSurfacePluginCatalogItemSchema>;
