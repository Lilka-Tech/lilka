import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify } from 'jose';

declare module 'fastify' {
  interface FastifyRequest {
    auth0Id?: string;
  }
}

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly jwks: ReturnType<typeof createRemoteJWKSet>;
  private readonly bearerTokenPrefix = 'Bearer ';

  constructor(private readonly auth0Domain: string) {
    this.jwks = createRemoteJWKSet(new URL(`https://${auth0Domain}/.well-known/jwks.json`));
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers.authorization;

    if (!authHeader || !authHeader.startsWith(this.bearerTokenPrefix)) {
      throw new UnauthorizedException('No authorization token');
    }

    const token = authHeader.slice(this.bearerTokenPrefix.length);

    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: `https://${this.auth0Domain}`,
      });

      request.auth0Id = payload.sub;
      return true;
    } catch (_error) {
      throw new UnauthorizedException('Invalid token');
    }
  }
}
