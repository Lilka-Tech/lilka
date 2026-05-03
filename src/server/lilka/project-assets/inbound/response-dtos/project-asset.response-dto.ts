import { z } from 'zod';

export namespace ProjectAssetResponseDto {
  export const ProjectAssetItemResponse = z.object({
    id: z.string(),
    projectId: z.string(),
    assetType: z.string(),
    assetId: z.string(),
    origin: z.string(),
    sourceListingId: z.string().nullable(),
    addedById: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  });

  export const ProjectAssetListResponse = z.array(ProjectAssetItemResponse);

  export const QueryProjectAssetsOutput = ProjectAssetListResponse;
  export const MutationAddAssetOutput = ProjectAssetItemResponse;
  export const MutationRemoveAssetOutput = z.object({ success: z.boolean() });
}

export type ProjectAssetItemResponse = z.infer<typeof ProjectAssetResponseDto.ProjectAssetItemResponse>;
