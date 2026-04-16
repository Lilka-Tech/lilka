import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

const SAFE_FILENAME_REGEX = /^[a-zA-Z0-9._\-/]+$/;
const SAFE_BRANCH_NAME_REGEX = /^[a-zA-Z0-9._\-/]+$/;
const SAFE_COMMIT_MSG_MAX_LENGTH = 1000;

@Injectable()
export class GitValidationService {
  constructor(private readonly logger: PinoLogger) {}

  validateFilePaths(files: string[]): void {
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
    if (!SAFE_BRANCH_NAME_REGEX.test(name)) {
      throw new Error(`Invalid branch name: ${name}. Only alphanumeric, underscore, hyphen and dot allowed.`);
    }
    if (name.length > 100) {
      throw new Error('Branch name too long (max 100 characters)');
    }
    return name;
  }

  sanitizeCommitMessage(message: string): string {
    if (message.length > SAFE_COMMIT_MSG_MAX_LENGTH) {
      throw new Error(`Commit message too long (max ${SAFE_COMMIT_MSG_MAX_LENGTH} characters)`);
    }
    return message.replace(/[`$]/g, '\\$&').replace(/"/g, '\\"');
  }

  sanitizeRemoteName(name: string): string {
    if (!/^[a-zA-Z0-9._-]+$/.test(name)) {
      throw new Error(`Invalid remote name: ${name}`);
    }
    return name;
  }
}
