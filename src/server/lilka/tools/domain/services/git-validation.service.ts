import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';

const SAFE_FILENAME_REGEX = /^[a-zA-Z0-9._\-/]+$/;
const SAFE_BRANCH_NAME_REGEX = /^[a-zA-Z0-9._\-/]+$/;
const SAFE_COMMIT_MSG_MAX_LENGTH = 1000;

@Injectable()
export class GitValidationService {
  constructor(
    @InjectPinoLogger(GitValidationService.name)
    private readonly logger: PinoLogger,
  ) {}

  validateFilePaths(files: string[]): void {
    this.logger.debug({ count: files.length }, 'Validating file paths');
    for (const file of files) {
      if (!SAFE_FILENAME_REGEX.test(file)) {
        throw new Error(`Invalid file path: ${file}. Only alphanumeric, underscore, hyphen, dot and forward slash allowed.`);
      }
      if (file.includes('..')) {
        throw new Error(`Path traversal not allowed: ${file}`);
      }
    }
  }

  sanitizeBranchName(name: string): string {
    this.logger.debug({ length: name.length }, 'Sanitizing branch name');
    if (!SAFE_BRANCH_NAME_REGEX.test(name)) {
      throw new Error(`Invalid branch name: ${name}. Only alphanumeric, underscore, hyphen and dot allowed.`);
    }
    if (name.length > 100) {
      throw new Error('Branch name too long (max 100 characters)');
    }
    return name;
  }

  sanitizeRefspec(refspec: string): string {
    this.logger.debug({ length: refspec.length }, 'Sanitizing refspec');
    if (refspec.startsWith('+') || refspec.includes('refs/tig/') || !/^(?:HEAD|[a-zA-Z0-9._\-/]+)(?::[a-zA-Z0-9._\-/]+)?$/.test(refspec)) {
      throw new Error(`Invalid or protected Git refspec: ${refspec}`);
    }
    if (refspec.length > 220) throw new Error('Git refspec too long');
    return refspec;
  }

  sanitizeCommitMessage(message: string): string {
    this.logger.debug({ length: message.length }, 'Sanitizing commit message');
    if (message.length > SAFE_COMMIT_MSG_MAX_LENGTH) {
      throw new Error(`Commit message too long (max ${SAFE_COMMIT_MSG_MAX_LENGTH} characters)`);
    }
    return message.replace(/[`$]/g, '\\$&').replace(/"/g, '\\"');
  }

  sanitizeRemoteName(name: string): string {
    this.logger.debug({ length: name.length }, 'Sanitizing remote name');
    if (!/^[a-zA-Z0-9._-]+$/.test(name)) {
      throw new Error(`Invalid remote name: ${name}`);
    }
    return name;
  }
}
