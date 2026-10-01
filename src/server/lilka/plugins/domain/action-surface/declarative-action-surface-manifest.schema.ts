import { z } from 'zod';

export const DeclarativeDiscoverActionSchema = z.object({
  id: z.string().regex(/^[a-z0-9._-]+$/i),
  label: z.string().min(1),
  description: z.string().optional(),
  toolName: z.string().optional(),
  fixedArgs: z.record(z.string(), z.unknown()).default({}),
  generatedFields: z.record(z.string(), z.unknown()).default({}),
  navigateTo: z.string().optional(),
  expandResult: z
    .object({
      path: z.string().min(1),
      labelField: z.string().min(1),
      descriptionField: z.string().optional(),
      navigateTo: z.string().min(1),
      bindArgs: z.record(z.string(), z.string()).default({}),
    })
    .optional(),
});

export const DeclarativeActionSurfaceStateSchema = z.object({
  id: z.string().regex(/^[a-z0-9._-]+$/i),
  observe: z.string().optional(),
  discover: z.array(DeclarativeDiscoverActionSchema).min(1),
});

export const DeclarativeActionSurfaceRequiresSchema = z
  .object({
    tools: z.array(z.string().min(1)).optional(),
    secrets: z.array(z.string().min(1)).optional(),
  })
  .partial()
  .optional();

export const DeclarativeActionSurfaceRuntimeSchema = z.enum(['declarative', 'sandbox']).default('declarative');

export const DeclarativeManifestSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9._-]+$/i),
    displayName: z.string().min(1),
    description: z.string().default(''),
    runtime: DeclarativeActionSurfaceRuntimeSchema.optional(),
    sandboxEntry: z.string().min(1).optional(),
    requires: DeclarativeActionSurfaceRequiresSchema,
    initialState: z.string().optional(),
    states: z.array(DeclarativeActionSurfaceStateSchema).default([]),
  })
  .superRefine((manifest, ctx) => {
    const runtime = manifest.runtime ?? 'declarative';
    if (runtime === 'sandbox') {
      if (!manifest.sandboxEntry) {
        ctx.addIssue({ code: 'custom', message: 'sandboxEntry is required when runtime is sandbox', path: ['sandboxEntry'] });
      }
      return;
    }
    if (manifest.states.length < 1) {
      ctx.addIssue({ code: 'custom', message: 'At least one state is required for declarative runtime', path: ['states'] });
      return;
    }
    const stateIds = new Set(manifest.states.map((state) => state.id));
    const initial = manifest.initialState ?? manifest.states[0]?.id;
    if (initial && !stateIds.has(initial)) {
      ctx.addIssue({ code: 'custom', message: 'initialState must reference a declared state', path: ['initialState'] });
    }
    for (const state of manifest.states) {
      for (const action of state.discover) {
        if (action.navigateTo && !stateIds.has(action.navigateTo)) {
          ctx.addIssue({ code: 'custom', message: `Unknown navigateTo state: ${action.navigateTo}`, path: ['states', state.id, action.id] });
        }
        if (action.expandResult && !stateIds.has(action.expandResult.navigateTo)) {
          ctx.addIssue({
            code: 'custom',
            message: `Unknown expandResult.navigateTo state: ${action.expandResult.navigateTo}`,
            path: ['states', state.id, action.id],
          });
        }
      }
    }
  });

export type DeclarativeDiscoverAction = z.infer<typeof DeclarativeDiscoverActionSchema>;
export type DeclarativeActionSurfaceState = z.infer<typeof DeclarativeActionSurfaceStateSchema>;
export type DeclarativeManifest = z.infer<typeof DeclarativeManifestSchema>;

export function extensionProviderId(manifestId: string): string {
  return `extension:${manifestId}`;
}
