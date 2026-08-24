import { Injectable } from '@nestjs/common';

const SAFE_BRANCH_NAME_REGEX = /^[a-zA-Z0-9._\-/]+$/;
const SAFE_COMMIT_MSG_MAX_LENGTH = 1000;

@Injectable()
export class GitBranchValidationService {
  sanitizeBranchName(name: string): string {
    if (!SAFE_BRANCH_NAME_REGEX.test(name)) {
      throw new Error(`Nome de branch inválido: ${name}`);
    }
    if (name.length > 100) {
      throw new Error('Nome de branch muito longo (máx. 100 caracteres).');
    }
    return name;
  }

  sanitizeCommitMessage(message: string): string {
    const trimmed = message.trim();
    if (!trimmed) {
      throw new Error('Informe uma mensagem de commit.');
    }
    if (trimmed.length > SAFE_COMMIT_MSG_MAX_LENGTH) {
      throw new Error(`Mensagem de commit muito longa (máx. ${SAFE_COMMIT_MSG_MAX_LENGTH} caracteres).`);
    }
    return trimmed;
  }

  sanitizeRemoteName(name: string): string {
    if (!/^[a-zA-Z0-9._-]+$/.test(name)) {
      throw new Error(`Remote inválido: ${name}`);
    }
    return name;
  }
}
