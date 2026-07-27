import { Injectable, UnauthorizedException } from '@nestjs/common';
import { type JWTPayload, jwtVerify, SignJWT } from 'jose';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { getAccessTokenTtl } from './google-id-token-verifier.service';

export interface ApiAccessTokenClaims {
  sub: string;
  name: string;
  email: string;
  picture?: string;
}

interface LilkaAccessTokenPayload extends JWTPayload {
  name?: string;
  email?: string;
  picture?: string;
  typ?: string;
}

const TOKEN_ISSUER = 'lilka-api';
const TOKEN_AUDIENCE = 'lilka-client';

@Injectable()
export class ApiAccessTokenService {
  private readonly secret: Uint8Array | null;

  constructor(
    @InjectPinoLogger(ApiAccessTokenService.name)
    private readonly logger: PinoLogger,
  ) {
    const rawSecret = process.env.API_JWT_SECRET;
    this.secret = rawSecret ? new TextEncoder().encode(rawSecret) : null;
  }

  async signAccessToken(claims: ApiAccessTokenClaims): Promise<string> {
    if (!this.secret) {
      throw new UnauthorizedException('API JWT secret is not configured');
    }

    return new SignJWT({
      name: claims.name,
      email: claims.email,
      picture: claims.picture,
      typ: 'access',
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.sub)
      .setIssuer(TOKEN_ISSUER)
      .setAudience(TOKEN_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(getAccessTokenTtl())
      .sign(this.secret);
  }

  async verifyAccessToken(token: string): Promise<ApiAccessTokenClaims> {
    if (!this.secret) {
      throw new UnauthorizedException('API JWT secret is not configured');
    }

    try {
      const { payload } = await jwtVerify(token, this.secret, {
        issuer: TOKEN_ISSUER,
        audience: TOKEN_AUDIENCE,
      });
      const accessPayload = payload as LilkaAccessTokenPayload;
      if (accessPayload.typ !== 'access') {
        throw new UnauthorizedException('Invalid access token type');
      }

      const sub = accessPayload.sub ?? null;
      const email = accessPayload.email ?? null;
      if (!sub || !email) {
        throw new UnauthorizedException('Access token is missing required claims');
      }

      return {
        sub,
        name: accessPayload.name ?? 'User',
        email,
        picture: accessPayload.picture,
      };
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      this.logger.warn(`Access token verification failed: ${(err as Error).message}`);
      throw new UnauthorizedException('Invalid bearer token');
    }
  }
}

export { TOKEN_AUDIENCE, TOKEN_ISSUER };
