import { Injectable } from '@nestjs/common';
import { SecretDirectoryPort } from '../../domain/services/secret-runtime-resolver.service';

/** Cloud name→id directory until a remote transport is wired on desktop. */
@Injectable()
export class UnconfiguredSecretDirectory extends SecretDirectoryPort {
  findUserSecretId(): Promise<string | null> {
    return Promise.resolve(null);
  }

  findSharedSecretId(): Promise<string | null> {
    return Promise.resolve(null);
  }

  findProjectSecretId(): Promise<string | null> {
    return Promise.resolve(null);
  }

  findUserProjectSecretId(): Promise<string | null> {
    return Promise.resolve(null);
  }
}
