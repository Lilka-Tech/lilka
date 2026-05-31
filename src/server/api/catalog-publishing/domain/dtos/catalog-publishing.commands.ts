export type SaveCatalogArtifactInput = {
  ref: string;
  kind: string;
  version: string | null;
  publisherId: string;
  payload: Record<string, unknown>;
};
