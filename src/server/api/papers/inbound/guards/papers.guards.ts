import { type CanActivate, ForbiddenException, Injectable } from '@nestjs/common';
import { isPaperWriteAllowed } from '../../domain/services/paper-runtime.config';

@Injectable()
export class PublicPaperReadGuard implements CanActivate {
  canActivate(): boolean {
    return true;
  }
}

@Injectable()
export class LocalPaperWriteGuard implements CanActivate {
  canActivate(): boolean {
    if (!isPaperWriteAllowed()) {
      throw new ForbiddenException('Paper write endpoints are only enabled in local development and tests.');
    }
    return true;
  }
}
