import { z } from 'zod';
import { AgencyVersionDto } from '../../domain/dtos/agency-version.dto';

export namespace AgencyVersionResponseDto {
  export const Item = AgencyVersionDto.Item;
  export const Detail = AgencyVersionDto.Detail;
  export const QueryVersionsByAgencyOutput = z.array(Item);
  export const QueryVersionByIdOutput = Detail.nullable();
  export const MutationCreateVersionOutput = Item;
  export const MutationRevertToVersionOutput = Item;
  export const QueryDiffVersionsOutput = AgencyVersionDto.DiffResponse;
}

export type AgencyVersionItemResponse = z.infer<typeof AgencyVersionResponseDto.Item>;
export type AgencyVersionDetailResponse = z.infer<typeof AgencyVersionResponseDto.Detail>;
