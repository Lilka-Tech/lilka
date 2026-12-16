import { Inject, Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { InjectPinoLogger, type PinoLogger } from 'nestjs-pino';
import { LinkVerificationService } from './link-verification.service';
import { LocalSecretVaultService } from './local-secret-vault.service';
import { RemotePlatformSessionService } from './remote-platform-session.service';

/** A reference to a named secret discovered in an env template like `${OPENAI_KEY}`. */
const SECRET_REFERENCE = /^\$\{([^}]+)\}$/;

/** Resolves secret names to ids for a given consumer, so the runtime can pull values from cache. */
export abstract class SecretDirectoryPort {
  /** Returns the id of the user-scoped secret with this name, or null if none. */
  abstract findUserSecretId(userId: string, name: string): Promise<string | null>;
  /** Returns the id of a secret shared with the user by this name, or null if none. */
  abstract findSharedSecretId(userId: string, name: string): Promise<string | null>;
  /** Returns the id of the project-scoped secret with this name, or null if none. */
  abstract findProjectSecretId(projectId: string, name: string): Promise<string | null>;
  /** Returns the id of the user's personal secret in this project with this name, or null if none. */
  abstract findUserProjectSecretId(userId: string, projectId: string, name: string): Promise<string | null>;
}

export interface RuntimeSecretContext {
  userId: string;
  /** When set, project-scoped secrets are resolvable for this project. */
  projectId?: string;
}

/**
 * Injects Lilka secret values into a runtime environment map. Any `${SECRET_NAME}` entry in the
 * provided env is replaced with the decrypted value, resolved in order:
 * project → user_project → user → shared (AD-022). Values are pulled from the local encrypted cache
 * via LinkVerificationService (which verifies entitlement/grant and never logs the value). The
 * resolver itself never logs a value either (SEC-08, SEC-09): only names, ids and hit/miss.
 *
 * A reference that cannot be resolved is left untouched by default so a missing optional secret does
 * not crash a launch; callers that require strictness can inspect the returned `unresolved` list.
 */
@Injectable()
export class SecretRuntimeResolverService {
  constructor(
    @Inject(SecretDirectoryPort) private readonly directory: SecretDirectoryPort,
    private readonly links: LinkVerificationService,
    @Optional() private readonly localVault?: LocalSecretVaultService,
    @Optional() @InjectPinoLogger(SecretRuntimeResolverService.name) private readonly logger?: PinoLogger,
    @Optional() private readonly sessions?: RemotePlatformSessionService,
  ) {}

  /**
   * Returns a copy of `env` with `${NAME}` references replaced by resolved secret values, plus the
   * list of names that could not be resolved. Non-reference values pass through unchanged.
   */
  async resolveEnv(env: Record<string, string>, ctx: RuntimeSecretContext): Promise<{ env: Record<string, string>; unresolved: string[] }> {
    const principal = await this.localVault?.resolvePrincipalId?.();
    if (principal && principal !== ctx.userId) throw new UnauthorizedException('Secret runtime principal mismatch');
    const remote = await this.sessions?.capture().catch(() => undefined);
    const assertCurrent = async () => {
      if (principal && (await this.localVault?.resolvePrincipalId?.()) !== principal) throw new UnauthorizedException('Secret runtime account changed');
      if (remote) await this.sessions?.assertCurrent(remote);
    };
    const unresolved: string[] = [];
    const resolved: Record<string, string> = {};
    for (const [key, value] of Object.entries(env)) {
      const match = SECRET_REFERENCE.exec(value);
      if (!match) {
        resolved[key] = value;
        continue;
      }
      const name = match[1].trim();
      if (!name) {
        resolved[key] = value;
        continue;
      }
      const secretValue = await this.resolveByName(name, ctx);
      await assertCurrent();
      if (secretValue === null) {
        unresolved.push(name);
        resolved[key] = value; // leave the reference intact; caller decides how strict to be
        continue;
      }
      resolved[key] = secretValue;
    }
    // Value-free observability: which env keys were injected and any unresolved names — never a value.
    this.logger?.debug({ injected: Object.keys(env).length, unresolved }, 'resolved runtime secret env');
    await assertCurrent();
    return { env: resolved, unresolved };
  }

  /** Resolves a single secret by name in precedence order: project → user_project → user → shared. */
  private async resolveByName(name: string, ctx: RuntimeSecretContext): Promise<string | null> {
    if (ctx.projectId) {
      let projectSecretId: string | null = null;
      try {
        projectSecretId = await this.directory.findProjectSecretId(ctx.projectId, name);
      } catch {
        /* Local vault remains available offline. */
      }
      if (projectSecretId) return this.links.downloadAndCache(ctx.projectId, projectSecretId);
      const localUserProject = await this.localVault?.resolveUserProjectByName(ctx.userId, ctx.projectId, name);
      if (localUserProject) return localUserProject;
      const userProjectSecretId = await this.directory.findUserProjectSecretId(ctx.userId, ctx.projectId, name);
      if (userProjectSecretId) return this.links.downloadAndCacheUserProjectSecret(ctx.userId, ctx.projectId, userProjectSecretId);
    }
    const userSecretId = await this.directory.findUserSecretId(ctx.userId, name);
    if (userSecretId) return this.links.downloadAndCacheUserSecret(ctx.userId, userSecretId);
    const localUserEnv = await this.localVault?.resolveUserEnvByName?.(name);
    if (localUserEnv) return localUserEnv;
    const sharedSecretId = await this.directory.findSharedSecretId(ctx.userId, name);
    if (sharedSecretId) return this.links.downloadAndCacheSharedSecret(ctx.userId, sharedSecretId);
    return null;
  }
}
