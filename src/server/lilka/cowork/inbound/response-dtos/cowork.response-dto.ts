import { CoworkDto } from '../../domain/dtos/cowork.dto';

export class CoworkResponseDto {
  static readonly ListFolderEnrichedResponse = CoworkDto.ListFolderEnrichedResponse;
  static readonly ClassifyBatchResponse = CoworkDto.ClassifyBatchResponse;
  static readonly DiffFilesResponse = CoworkDto.DiffFilesResponse;
  static readonly SmartFoldersResponse = CoworkDto.SmartFoldersResponse;
  static readonly ApplySuggestionsResponse = CoworkDto.ApplySuggestionsResponse;
  static readonly MarkPathSeenResponse = CoworkDto.MarkPathSeenResponse;
}
