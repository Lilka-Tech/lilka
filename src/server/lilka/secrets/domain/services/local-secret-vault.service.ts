import { createHash, randomBytes } from 'node:crypto';
import { access, chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProjectEntity } from '@/server/lilka/projects/domain/entities/project.entity';
import { UserConfigFileService } from '@/server/lilka/user-settings/domain/services/user-config-file.service';
import { GetOrCreateDefaultUserSettingsUseCase } from '@/server/lilka/user-settings/domain/use-cases/get-or-create-default-user-settings.use-case';
import { DOTAGENTS_DIR } from '@/server/shared/dotagents';
import { parseEnvFile, removeEnvKeys, upsertEnvFile } from '@/server/shared/dotagents/dotagents-user-config.schema';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { runSerializedRepositoryWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import { LocalSecretVaultEntity } from '../entities/local-secret-vault.entity';
import { LocalSecretCacheService } from './local-secret-cache.service';

export type LocalSecretMeta = { id: string; name: string };

export type ProjectEnvStorageInfo = {
  envPath: string | null;
  targetEnvPath: string;
  examplePath: string | null;
  requiredKeys: string[];
  missingKeys: string[];
  configuredKeys: string[];
};

const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Generates a stable RFC 4122 v5-formatted UUID from `(envPath, keyName)` so `.agents/.env` rows have deterministic IDs. */
export function deterministicEnvSecretId(scopeKey: string, name: string): string {
  const bytes = createHash('sha256').update(`lilka-dotagents-env:${scopeKey}:${name}`).digest().subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Local secret store backed by DotAgents `.env` files (`<project>/.agents/.env` for project scope,
 * `~/.agents/.env` for user scope) written atomically with `0600` permissions.
 *
 * Pre-existing secrets stored in the legacy SQLite vault are transparently migrated into
 * `.agents/.env` on first access so no credentials are lost.
 */
@Injectable()
export class LocalSecretVaultService {
  private readonly writeLocks = new Map<string, Promise<unknown>>();
  private readonly migratedScopes = new Set<string>();

  constructor(
    @Optional() private readonly cache: LocalSecretCacheService | undefined,
    @Optional() @InjectRepository(LocalSecretVaultEntity) private readonly legacyVault: Repository<LocalSecretVaultEntity> | undefined,
    private readonly getUserSettings: GetOrCreateDefaultUserSettingsUseCase,
    @Optional() @InjectRepository(ProjectEntity) private readonly projects?: Repository<ProjectEntity>,
    @Optional() private readonly userConfig?: UserConfigFileService,
  ) {}

  async resolvePrincipalId(): Promise<string> {
    const settings = await this.getUserSettings.execute();
    return settings.activeAccountId ?? settings.id;
  }

  userProjectCacheKey(principalId: string, projectId: string): string {
    return LocalSecretCacheService.userProjectKey(principalId, projectId);
  }

  async resolveProjectEnvPaths(principalId: string, projectId: string): Promise<{ envPath: string; examplePath: string; isProjectWorkspaceEnv: boolean }> {
    const project = this.projects ? await this.projects.findOneBy({ id: projectId as never }) : null;
    const localFolderPath = project?.localFolderPath?.trim();
    const isOwner = !project?.ownerId || project.ownerId === principalId;

    if (localFolderPath && isOwner) {
      const dir = join(localFolderPath, DOTAGENTS_DIR);
      return { envPath: join(dir, '.env'), examplePath: join(dir, '.env.example'), isProjectWorkspaceEnv: true };
    }

    const baseDir = !isOwner
      ? join(resolveLilkaDataDirectory(), 'principals', principalId, 'projects', projectId, DOTAGENTS_DIR)
      : join(resolveLilkaDataDirectory(), 'projects', projectId, DOTAGENTS_DIR);

    return { envPath: join(baseDir, '.env'), examplePath: join(baseDir, '.env.example'), isProjectWorkspaceEnv: false };
  }

  getUserEnvPath(): string {
    return this.userConfig?.envPath() ?? join(resolveLilkaDataDirectory(), DOTAGENTS_DIR, '.env');
  }

  async listUserProjectSecrets(principalId: string, projectId: string): Promise<LocalSecretMeta[]> {
    const paths = await this.resolveProjectEnvPaths(principalId, projectId);
    await this.migrateLegacyVaultIfNeeded(principalId, projectId, paths);
    const entries = await this.readEnvMap(paths.envPath);
    return [...entries.keys()].sort((a, b) => a.localeCompare(b)).map((name) => ({ id: deterministicEnvSecretId(paths.envPath, name), name }));
  }

  async createUserProjectSecret(principalId: string, projectId: string, name: string, value: string): Promise<LocalSecretMeta> {
    const paths = await this.resolveProjectEnvPaths(principalId, projectId);
    await this.migrateLegacyVaultIfNeeded(principalId, projectId, paths);
    return this.serializePathWrite(paths.envPath, async () => {
      const source = await this.readFileOrEmpty(paths.envPath);
      const existing = parseEnvFile(source);
      if (existing.has(name)) {
        throw new ConflictException(`Secret "${name}" already exists in this scope`);
      }
      await this.writeEnvContent(paths, upsertEnvFile(source, { [name]: value }), [name]);
      return { id: deterministicEnvSecretId(paths.envPath, name), name };
    });
  }

  async upsertUserProjectSecret(principalId: string, projectId: string, name: string, value: string): Promise<LocalSecretMeta> {
    const [saved] = await this.upsertUserProjectSecrets(principalId, projectId, { [name]: value });
    if (!saved) {
      throw new NotFoundException('Secret could not be saved');
    }
    return saved;
  }

  async upsertUserProjectSecrets(principalId: string, projectId: string, entries: Record<string, string>): Promise<LocalSecretMeta[]> {
    const cleanEntries = Object.fromEntries(Object.entries(entries).filter(([key, val]) => key.trim().length > 0 && val.length > 0));
    const keys = Object.keys(cleanEntries);
    if (keys.length === 0) return [];

    const paths = await this.resolveProjectEnvPaths(principalId, projectId);
    await this.migrateLegacyVaultIfNeeded(principalId, projectId, paths);
    return this.serializePathWrite(paths.envPath, async () => {
      const source = await this.readFileOrEmpty(paths.envPath);
      await this.writeEnvContent(paths, upsertEnvFile(source, cleanEntries), keys);
      return keys.map((name) => ({ id: deterministicEnvSecretId(paths.envPath, name), name }));
    });
  }

  async revokeUserProjectSecret(principalId: string, projectId: string, secretId: string): Promise<void> {
    const paths = await this.resolveProjectEnvPaths(principalId, projectId);
    await this.migrateLegacyVaultIfNeeded(principalId, projectId, paths);
    await this.serializePathWrite(paths.envPath, async () => {
      const source = await this.readFileOrEmpty(paths.envPath);
      const entries = parseEnvFile(source);
      const targetName = [...entries.keys()].find((key) => deterministicEnvSecretId(paths.envPath, key) === secretId);
      if (!targetName) {
        throw new NotFoundException('Secret not found');
      }
      await this.atomicWriteFile(paths.envPath, removeEnvKeys(source, [targetName]), 0o600);
    });
  }

  async revealUserProjectSecret(principalId: string, projectId: string, secretId: string): Promise<string> {
    const paths = await this.resolveProjectEnvPaths(principalId, projectId);
    await this.migrateLegacyVaultIfNeeded(principalId, projectId, paths);
    const entries = await this.readEnvMap(paths.envPath);
    for (const [key, value] of entries) {
      if (deterministicEnvSecretId(paths.envPath, key) === secretId) {
        return value;
      }
    }
    throw new NotFoundException('Secret not found');
  }

  async resolveUserProjectByName(principalId: string, projectId: string, name: string): Promise<string | null> {
    const paths = await this.resolveProjectEnvPaths(principalId, projectId);
    await this.migrateLegacyVaultIfNeeded(principalId, projectId, paths);
    const entries = await this.readEnvMap(paths.envPath);
    return entries.get(name) ?? null;
  }

  async readUserProjectEnvMap(principalId: string, projectId: string): Promise<Map<string, string>> {
    const paths = await this.resolveProjectEnvPaths(principalId, projectId);
    await this.migrateLegacyVaultIfNeeded(principalId, projectId, paths);
    return this.readEnvMap(paths.envPath);
  }

  async getProjectEnvInfo(principalId: string, projectId: string): Promise<ProjectEnvStorageInfo> {
    const paths = await this.resolveProjectEnvPaths(principalId, projectId);
    await this.migrateLegacyVaultIfNeeded(principalId, projectId, paths);
    const envSource = await readFile(paths.envPath, 'utf8').catch(() => null);
    const exampleSource = await readFile(paths.examplePath, 'utf8').catch(() => null);
    const configuredKeys = [...parseEnvFile(envSource ?? '').keys()].sort((a, b) => a.localeCompare(b));
    const configuredSet = new Set(configuredKeys);
    const requiredKeys = exampleSource ? [...parseEnvFile(exampleSource).keys()] : [];
    const exists = await access(paths.envPath)
      .then(() => true)
      .catch(() => false);
    return {
      envPath: exists ? paths.envPath : null,
      targetEnvPath: paths.envPath,
      examplePath: exampleSource !== null ? paths.examplePath : null,
      requiredKeys,
      missingKeys: requiredKeys.filter((key) => !configuredSet.has(key)),
      configuredKeys,
    };
  }

  async listUserEnvSecretNames(): Promise<string[]> {
    const map = await this.readUserEnvMap();
    return [...map.keys()].sort((a, b) => a.localeCompare(b));
  }

  async readUserEnvMap(): Promise<Map<string, string>> {
    if (this.userConfig) return this.userConfig.readEnv();
    return this.readEnvMap(this.getUserEnvPath());
  }

  async resolveUserEnvByName(name: string): Promise<string | null> {
    const map = await this.readUserEnvMap();
    return map.get(name) ?? null;
  }

  async upsertUserEnvSecrets(entries: Record<string, string>): Promise<string[]> {
    const cleanEntries = Object.fromEntries(Object.entries(entries).filter(([key, val]) => key.trim().length > 0 && val.length > 0));
    const keys = Object.keys(cleanEntries);
    if (keys.length === 0) return [];
    if (this.userConfig) {
      await this.userConfig.upsertEnv(cleanEntries);
      await this.userConfig.ensureEnvExample();
      return keys;
    }
    const envPath = this.getUserEnvPath();
    await this.serializePathWrite(envPath, async () => {
      const source = await this.readFileOrEmpty(envPath);
      await this.atomicWriteFile(envPath, upsertEnvFile(source, cleanEntries), 0o600);
    });
    return keys;
  }

  /**
   * Migrates any legacy SQLite local vault entries for `(principalId, projectId)` into `.agents/.env`
   * once per scope, preserving any keys that already exist in `.agents/.env`.
   */
  private async migrateLegacyVaultIfNeeded(
    principalId: string,
    projectId: string,
    paths: { envPath: string; examplePath: string; isProjectWorkspaceEnv: boolean },
  ): Promise<void> {
    const legacyVault = this.legacyVault;
    const cache = this.cache;
    if (!legacyVault || !cache) return;
    const cacheKey = this.userProjectCacheKey(principalId, projectId);
    const migrationKey = `${cacheKey}:${paths.envPath}`;
    if (this.migratedScopes.has(migrationKey)) return;

    const rows = await legacyVault.find({ where: { cacheKey } });
    if (rows.length === 0) {
      this.migratedScopes.add(migrationKey);
      return;
    }

    await this.serializePathWrite(paths.envPath, async () => {
      const remainingRows = await legacyVault.find({ where: { cacheKey } });
      if (remainingRows.length === 0) {
        this.migratedScopes.add(migrationKey);
        return;
      }

      const source = await this.readFileOrEmpty(paths.envPath);
      const current = parseEnvFile(source);
      const toInsert: Record<string, string> = {};
      const migratedRowIds: string[] = [];

      for (const row of remainingRows) {
        if (current.has(row.name)) {
          migratedRowIds.push(row.id);
          continue;
        }
        try {
          const decrypted = await cache.read(cacheKey, row.id);
          if (decrypted !== null) {
            toInsert[row.name] = decrypted;
            migratedRowIds.push(row.id);
          }
        } catch {
          // If safeStorage is unavailable in this environment, leave the legacy row intact.
        }
      }

      const insertedKeys = Object.keys(toInsert);
      if (insertedKeys.length > 0) {
        await this.writeEnvContent(paths, upsertEnvFile(source, toInsert), insertedKeys);
      }

      for (const id of migratedRowIds) {
        await cache.evict(cacheKey, id).catch(() => undefined);
        await runSerializedRepositoryWrite(legacyVault, () => legacyVault.delete({ id })).catch(() => undefined);
      }
      this.migratedScopes.add(migrationKey);
    });
  }

  private async writeEnvContent(
    paths: { envPath: string; examplePath: string; isProjectWorkspaceEnv: boolean },
    content: string,
    addedKeys: string[],
  ): Promise<void> {
    await this.atomicWriteFile(paths.envPath, content, 0o600);
    if (paths.isProjectWorkspaceEnv) {
      await this.ensureDotAgentsGitignore(paths.envPath);
    }
    await this.syncEnvExample(paths.examplePath, addedKeys);
  }

  private async ensureDotAgentsGitignore(envPath: string): Promise<void> {
    const gitignorePath = join(dirname(envPath), '.gitignore');
    const current = await readFile(gitignorePath, 'utf8').catch(() => null);
    if (current !== null) {
      const lines = current.split(/\r?\n/).map((line) => line.trim());
      if (lines.includes('.env') || lines.includes('/.env')) return;
      const separator = current.length > 0 && !current.endsWith('\n') ? '\n' : '';
      await this.atomicWriteFile(gitignorePath, `${current}${separator}.env\n`, 0o644);
      return;
    }
    await this.atomicWriteFile(gitignorePath, '.env\n', 0o644);
  }

  private async syncEnvExample(examplePath: string, keys: string[]): Promise<void> {
    const validKeys = keys.filter((key) => ENV_KEY_PATTERN.test(key));
    if (validKeys.length === 0) return;
    const current = await readFile(examplePath, 'utf8').catch(() => '');
    const existing = parseEnvFile(current);
    const missing = validKeys.filter((key) => !existing.has(key));
    if (missing.length === 0) return;
    const additions = missing.map((key) => `${key}=`).join('\n');
    const base = current.replace(/\s*$/, '');
    const next = base ? `${base}\n${additions}\n` : `${additions}\n`;
    await this.atomicWriteFile(examplePath, next, 0o644);
  }

  private async readEnvMap(envPath: string): Promise<Map<string, string>> {
    const source = await this.readFileOrEmpty(envPath);
    return parseEnvFile(source);
  }

  private async readFileOrEmpty(filePath: string): Promise<string> {
    return readFile(filePath, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
  }

  private async atomicWriteFile(filePath: string, content: string, mode: number): Promise<void> {
    await mkdir(dirname(filePath), { recursive: true });
    const temporary = `${filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(temporary, content, { encoding: 'utf8', mode });
    await chmod(temporary, mode);
    await rename(temporary, filePath);
  }

  private async serializePathWrite<T>(pathKey: string, task: () => Promise<T>): Promise<T> {
    const previous = this.writeLocks.get(pathKey) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const next = previous.catch(() => undefined).then(() => gate);
    this.writeLocks.set(pathKey, next);
    await previous.catch(() => undefined);
    try {
      return await task();
    } finally {
      release();
      if (this.writeLocks.get(pathKey) === next) {
        this.writeLocks.delete(pathKey);
      }
    }
  }
}
