import type { DeclarativeManifest } from './declarative-action-surface-manifest.schema';

export type ActionSurfaceExtensionBinding = {
  manifest: DeclarativeManifest;
  /** Absolute path to the action-surface component directory (parent of manifest.yaml). */
  componentDir?: string | null;
  workspaceRoot?: string | null;
};
