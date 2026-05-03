import { CoworkDto } from '../../domain/dtos/cowork.dto';

export class CoworkResponseDto {
  static readonly ListFolderEnrichedResponse = CoworkDto.ListFolderEnrichedResponse;
  static readonly DiffFilesResponse = CoworkDto.DiffFilesResponse;
  static readonly FolderChangeEvent = CoworkDto.FolderChangeEvent;
}
