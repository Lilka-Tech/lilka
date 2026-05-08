import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { EnvAdapter } from '../modules/env/env.adapter';
import { BEARER_TOKEN_PREFIX, type RequestWithAuth } from '../types/auth.type';

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;

  constructor(private readonly envAdapter: EnvAdapter) {
    this.jwks = createRemoteJWKSet(this.envAdapter.authJwksUrl);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = this.getRequest(context);
    const token = this.extractBearerToken(request);

    const payload = await this.verifyToken(token);

    request.sub = this.getSubject(payload);

    return true;
  }

  private getRequest(context: ExecutionContext): RequestWithAuth {
    return context.switchToHttp().getRequest<RequestWithAuth>();
  }

  private extractBearerToken(request: RequestWithAuth): string {
    const authHeader = request.headers.authorization;

    if (!authHeader?.startsWith(BEARER_TOKEN_PREFIX)) {
      throw new UnauthorizedException('Invalid token');
    }

    return authHeader.slice(BEARER_TOKEN_PREFIX.length);
  }

  private async verifyToken(token: string): Promise<JWTPayload> {
    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: this.envAdapter.authIssuer,
      });

      return payload;
    } catch {
      throw new UnauthorizedException('Invalid token');
    }
  }

  private getSubject(payload: JWTPayload): string {
    if (!payload.sub) {
      throw new UnauthorizedException('Invalid token');
    }

    return payload.sub;
  }
}