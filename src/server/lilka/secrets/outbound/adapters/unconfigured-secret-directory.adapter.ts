import { Injectable } from '@nestjs/common';
import { SecretDirectoryPort } from '../../domain/services/secret-runtime-resolver.service';

/**
 * Default directory binding used when no live cloud transport is configured. It resolves no names,
 * so runtime injection safely leaves `${NAME}` references untouched rather than guessing. Production
 * wiring replaces this with a real client that maps names to ids per scope.
 */
@Injectable()
export class UnconfiguredSecretDirectory extends SecretDirectoryPort {
  findUserSecretId(_userId: string, _name: string): Promise<string | null> {
    return Promise.resolve(null);
  }

  findSharedSecretId(_userId: string, _name: string): Promise<string | null> {
    return Promise.resolve(null);
  }

  findProjectSecretId(_projectId: string, _name: string): Promise<string | null> {
    return Promise.resolve(null);
  }

  findUserProjectSecretId(_userId: string, _projectId: string, _name: string): Promise<string | null> {
    return Promise.resolve(null);
  }
}
