import { z } from 'zod';

export namespace ProjectAssetDto {
  export const AssetTypeEnum = z.enum(['agent', 'agency', 'theme', 'iconTheme', 'skill', 'mcp']);

  export const AddAssetInput = z.object({
    projectId: z.uuid(),
    assetType: AssetTypeEnum,
    assetId: z.uuid(),
  });

  export const RemoveAssetInput = z.object({
    projectId: z.uuid(),
    assetType: AssetTypeEnum,
    assetId: z.uuid(),
  });

  export const QueryProjectAssetsInput = z.object({
    projectId: z.uuid(),
    assetType: AssetTypeEnum.optional(),
  });
}

export type AddAssetInput = z.infer<typeof ProjectAssetDto.AddAssetInput>;
export type RemoveAssetInput = z.infer<typeof ProjectAssetDto.RemoveAssetInput>;
export type QueryProjectAssetsInput = z.infer<typeof ProjectAssetDto.QueryProjectAssetsInput>;
