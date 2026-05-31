import { Injectable } from '@nestjs/common';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';
import { TerminalPathValidatorContract } from '../../domain/contracts/terminal-path-validator.contract';

@Injectable()
export class FilesystemTerminalPathValidatorAdapter implements TerminalPathValidatorContract {
  constructor(private readonly fileValidationService: FileValidationService) {}

  validatePath(userPath: string): Promise<string> {
    return this.fileValidationService.validatePath(userPath);
  }
}
