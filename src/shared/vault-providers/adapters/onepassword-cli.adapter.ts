import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { resolveCliBinary } from '../cli-binary-resolver';
import { generateStrongPassword } from '../password-generator';
import type {
  CreateWebLoginInput,
  EnvSecretsProviderCapability,
  PasswordRecipe,
  UpsertEnvSecretInput,
  UpsertEnvSecretResult,
  VaultFieldSummary,
  VaultItemSummary,
  VaultProviderAccount,
  VaultProviderAdapter,
  VaultProviderCapabilities,
  VaultProviderHealth,
  VaultSummary,
  WebLoginAutofillProviderCapability,
  WebLoginCandidate,
  WebLoginCredentials,
} from '../vault-provider.types';
import type { VaultProviderConfig } from '../vault-provider-config.schema';
import { formatOnePasswordReference, validateVaultReference } from '../vault-reference';

export interface CliProcessResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface CliProcessOptions {
  stdin?: string;
  timeoutMs?: number;
  maxBufferBytes?: number;
}

export type CliProcessRunner = (binaryPath: string, args: string[], options?: CliProcessOptions) => Promise<CliProcessResult>;

const DEFAULT_TIMEOUT_MS = 45_000;
const HEALTH_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_BUFFER_BYTES = 10 * 1024 * 1024;

const defaultCliProcessRunner: CliProcessRunner = (binaryPath, args, options = {}) =>
  new Promise((resolve, reject) => {
    const maxBuffer = options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const child = spawn(binaryPath, args, {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      reject(new Error(`1Password CLI timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    const finalize = (result: CliProcessResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill('SIGKILL');
      reject(error);
    };

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes > maxBuffer) {
        fail(new Error('1Password CLI output exceeded buffer limit'));
        return;
      }
      stdoutChunks.push(chunk);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderrBytes += chunk.length;
      if (stderrBytes > maxBuffer) {
        fail(new Error('1Password CLI error output exceeded buffer limit'));
        return;
      }
      stderrChunks.push(chunk);
    });

    child.on('error', (error) => fail(error));
    child.on('close', (code) => {
      finalize({
        exitCode: code ?? 1,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      });
    });

    if (options.stdin !== undefined) {
      child.stdin.end(options.stdin, 'utf8');
    } else {
      child.stdin.end();
    }
  });

function startSentinel(nonce: string, index: number): string {
  return `===LILKA:${nonce}:${index}:START===`;
}

function endSentinel(nonce: string, index: number): string {
  return `===LILKA:${nonce}:${index}:END===`;
}

/**
 * Builds an `op inject` template wrapping each reference in random 128-bit sentinel lines
 * so a single invocation (one Touch ID prompt) resolves multi-line secrets losslessly.
 */
export function buildOpInjectTemplate(refs: Record<string, string>, nonce: string): { template: string; keys: string[] } {
  const keys = Object.keys(refs);
  const blocks = keys.map((key, index) => {
    const ref = refs[key].trim();
    const validation = validateVaultReference(ref);
    if (!validation.valid || validation.scheme !== 'op://') {
      throw new Error(`Invalid 1Password reference for "${key}": ${validation.valid ? 'expected op:// URI' : validation.reason}`);
    }
    return `${startSentinel(nonce, index)}\n{{ ${ref} }}\n${endSentinel(nonce, index)}`;
  });
  return { template: `${blocks.join('\n')}\n`, keys };
}

export function parseOpInjectOutput(output: string, keys: string[], nonce: string): Record<string, string> {
  const resolved: Record<string, string> = {};
  for (let index = 0; index < keys.length; index += 1) {
    const startMarker = `${startSentinel(nonce, index)}\n`;
    const endMarker = `\n${endSentinel(nonce, index)}`;
    const startPos = output.indexOf(startMarker);
    if (startPos === -1) {
      throw new Error(`Failed to parse resolved secret for "${keys[index]}": missing start sentinel`);
    }
    const valueStart = startPos + startMarker.length;
    const endPos = output.indexOf(endMarker, valueStart);
    if (endPos === -1) {
      throw new Error(`Failed to parse resolved secret for "${keys[index]}": missing end sentinel`);
    }
    resolved[keys[index]] = output.slice(valueStart, endPos);
  }
  return resolved;
}

// biome-ignore-start lint/style/useNamingConvention: 1Password CLI JSON payloads use snake_case field names.
interface RawOpAccount {
  user_uuid?: string;
  account_uuid?: string;
  url?: string;
  email?: string;
  shorthand?: string;
}

interface RawOpVault {
  id?: string;
  name?: string;
}

interface RawOpUrl {
  href?: string;
  primary?: boolean;
}

interface RawOpItemSummary {
  id?: string;
  title?: string;
  category?: string;
  additional_information?: string;
  urls?: RawOpUrl[];
  vault?: RawOpVault;
}
// biome-ignore-end lint/style/useNamingConvention: 1Password CLI JSON payloads use snake_case field names.

interface RawOpSection {
  id?: string;
  label?: string;
}

interface RawOpField {
  id?: string;
  label?: string;
  type?: string;
  purpose?: string;
  value?: string;
  totp?: string;
  reference?: string;
  section?: RawOpSection;
}

interface RawOpItemDetail extends RawOpItemSummary {
  fields?: RawOpField[];
  sections?: RawOpSection[];
}

const DESKTOP_DISABLED_PATTERNS = [
  'turn on',
  'integrate with 1password cli',
  'desktop app integration',
  'no accounts configured',
  'you are not currently signed in',
];

const LOCKED_PATTERNS = ['authentication', 'locked', 'authorization', 'biometric', 'session expired'];

function classifyOpError(stderr: string): 'desktop_integration_disabled' | 'locked' | 'error' {
  const lower = stderr.toLowerCase();
  if (DESKTOP_DISABLED_PATTERNS.some((pattern) => lower.includes(pattern))) return 'desktop_integration_disabled';
  if (LOCKED_PATTERNS.some((pattern) => lower.includes(pattern))) return 'locked';
  return 'error';
}

function sanitizeOpStderr(stderr: string): string {
  return stderr.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 320);
}

function parseJsonArray<T>(stdout: string): T[] {
  const parsed = JSON.parse(stdout || '[]') as unknown;
  return Array.isArray(parsed) ? (parsed as T[]) : [];
}

function slugifyFieldId(label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || 'secret_value';
}

function mapLoginCandidate(item: RawOpItemSummary): WebLoginCandidate | null {
  if (!item.id) return null;
  const urls = (item.urls ?? []).map((entry) => entry.href?.trim() ?? '').filter((href) => href.length > 0);
  return {
    id: item.id,
    title: item.title?.trim() || item.id,
    username: item.additional_information?.trim() ?? '',
    urls,
    vaultId: item.vault?.id ?? '',
    vaultName: item.vault?.name ?? '',
  };
}

function mapRawOpAccount(acc: RawOpAccount): VaultProviderAccount {
  return {
    id: acc.account_uuid ?? acc.user_uuid ?? acc.shorthand ?? acc.email ?? 'default',
    ...(acc.url ? { url: acc.url } : {}),
    ...(acc.email ? { email: acc.email } : {}),
    ...(acc.shorthand ? { shorthand: acc.shorthand } : {}),
  };
}

function isNamedOpField(field: RawOpField): field is RawOpField & { id: string } {
  return Boolean(field.id);
}

function resolveDetailRefNames(detail: RawOpItemDetail, itemId: string, fallbackVault: string): { vaultRefName: string; itemRefName: string } {
  const vaultRefName = detail.vault?.name || detail.vault?.id || fallbackVault;
  const itemRefName = detail.title || detail.id || itemId;
  return { vaultRefName, itemRefName };
}

function mapRawOpField(field: RawOpField & { id: string }, vaultRefName: string, itemRefName: string): VaultFieldSummary {
  const label = field.label?.trim() || field.id;
  const sectionLabel = field.section?.label?.trim() || undefined;
  const reference =
    field.reference?.trim() || (vaultRefName && itemRefName ? formatOnePasswordReference(vaultRefName, itemRefName, label, sectionLabel) : undefined);
  return {
    id: field.id,
    label,
    type: field.type ?? 'STRING',
    ...(sectionLabel ? { section: sectionLabel } : {}),
    ...(reference ? { reference } : {}),
  };
}

function extractItemFieldString(fields: RawOpField[], predicate: (field: RawOpField) => boolean): string {
  const found = fields.find(predicate);
  return typeof found?.value === 'string' ? found.value : '';
}

function hasPasskeyField(fields: RawOpField[]): boolean {
  return fields.some((field) => String(field.type ?? '').toUpperCase() === 'PASSKEY');
}

const ONEPASSWORD_CLI_CAPABILITIES: VaultProviderCapabilities = {
  envSecrets: true,
  webLoginAutofill: true,
  pushSecrets: true,
  passwordGeneration: true,
};

export class OnePasswordCliAdapter implements VaultProviderAdapter, EnvSecretsProviderCapability, WebLoginAutofillProviderCapability {
  readonly id: string;
  readonly type = '1password_cli' as const;
  readonly label: string;
  readonly capabilities: VaultProviderCapabilities = ONEPASSWORD_CLI_CAPABILITIES;

  private readonly config: VaultProviderConfig;
  private readonly runner: CliProcessRunner;
  private readonly resolveBinary: () => string | null;

  constructor(
    config: VaultProviderConfig,
    options?: {
      runner?: CliProcessRunner;
      resolveBinary?: () => string | null;
    },
  ) {
    this.config = config;
    this.id = config.id;
    this.label = config.label ?? '1Password';
    this.runner = options?.runner ?? defaultCliProcessRunner;
    this.resolveBinary = options?.resolveBinary ?? (() => resolveCliBinary('op', config.binary_path));
  }

  private accountArgs(): string[] {
    const account = this.config.account?.trim();
    return account ? ['--account', account] : [];
  }

  private requireBinary(): string {
    const binaryPath = this.resolveBinary();
    if (!binaryPath) {
      throw new Error('1Password CLI (op) was not found. Install it or configure a custom binary path.');
    }
    return binaryPath;
  }

  private async runOp(args: string[], options: CliProcessOptions = {}): Promise<string> {
    const binaryPath = this.requireBinary();
    const result = await this.runner(binaryPath, args, options);
    if (result.exitCode !== 0) {
      const detail = sanitizeOpStderr(result.stderr || result.stdout);
      throw new Error(detail || `1Password CLI exited with code ${result.exitCode}`);
    }
    return result.stdout;
  }

  private healthBase(status: VaultProviderHealth['status'], extra: Partial<VaultProviderHealth> = {}): VaultProviderHealth {
    return {
      providerId: this.id,
      type: this.type,
      label: this.label,
      enabled: this.config.enabled,
      status,
      capabilities: this.capabilities,
      ...extra,
    };
  }

  private async readOpVersion(binaryPath: string): Promise<{ version?: string; error?: VaultProviderHealth }> {
    try {
      const verResult = await this.runner(binaryPath, ['--version'], { timeoutMs: HEALTH_TIMEOUT_MS });
      if (verResult.exitCode !== 0) {
        return {
          error: this.healthBase('error', { binaryPath, message: sanitizeOpStderr(verResult.stderr) || `op --version exited with code ${verResult.exitCode}` }),
        };
      }
      return { version: verResult.stdout.trim() || undefined };
    } catch (error) {
      return { error: this.healthBase('error', { binaryPath, message: error instanceof Error ? error.message : 'Failed to execute op CLI.' }) };
    }
  }

  private async readOpAccounts(binaryPath: string, version?: string): Promise<VaultProviderHealth> {
    try {
      const accResult = await this.runner(binaryPath, ['account', 'list', '--format', 'json'], { timeoutMs: HEALTH_TIMEOUT_MS });
      if (accResult.exitCode !== 0) {
        const message = sanitizeOpStderr(accResult.stderr || accResult.stdout) || undefined;
        return this.healthBase(classifyOpError(accResult.stderr || accResult.stdout), { version, binaryPath, message });
      }
      const accounts = parseJsonArray<RawOpAccount>(accResult.stdout).map(mapRawOpAccount);
      if (accounts.length === 0) {
        return this.healthBase('desktop_integration_disabled', {
          version,
          binaryPath,
          accounts: [],
          message: 'No 1Password accounts detected. Enable "Integrate with 1Password CLI" in 1Password Desktop > Settings > Developer.',
        });
      }
      return this.healthBase('ready', { version, binaryPath, accounts });
    } catch (error) {
      return this.healthBase('error', { version, binaryPath, message: error instanceof Error ? error.message : 'Failed to inspect 1Password accounts.' });
    }
  }

  async probeHealth(): Promise<VaultProviderHealth> {
    const binaryPath = this.resolveBinary();
    if (!binaryPath) {
      return this.healthBase('not_installed', { message: '1Password CLI (op) not found on PATH or standard install locations.' });
    }
    const ver = await this.readOpVersion(binaryPath);
    if (ver.error) return ver.error;
    return this.readOpAccounts(binaryPath, ver.version);
  }

  async listVaults(): Promise<VaultSummary[]> {
    const stdout = await this.runOp(['vault', 'list', '--format', 'json', ...this.accountArgs()]);
    return parseJsonArray<RawOpVault>(stdout)
      .filter((vault): vault is { id: string; name: string } => Boolean(vault.id && vault.name))
      .map((vault) => ({ id: vault.id, name: vault.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async listItems(vaultId?: string): Promise<VaultItemSummary[]> {
    const targetVault = vaultId?.trim() || this.config.default_vault?.trim();
    const args = ['item', 'list', '--format', 'json', ...(targetVault ? ['--vault', targetVault] : []), ...this.accountArgs()];
    const stdout = await this.runOp(args);
    return parseJsonArray<RawOpItemSummary>(stdout)
      .filter((item): item is RawOpItemSummary & { id: string } => Boolean(item.id))
      .map((item) => ({
        id: item.id,
        title: item.title?.trim() || item.id,
        category: item.category?.trim() || 'ITEM',
        vaultId: item.vault?.id ?? targetVault ?? '',
        vaultName: item.vault?.name ?? '',
      }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  async getItemFields(itemId: string, vaultId?: string): Promise<VaultFieldSummary[]> {
    const targetVault = vaultId?.trim() || this.config.default_vault?.trim() || '';
    // Intentionally omit `--reveal`: field discovery only needs metadata and `op://` references.
    const args = ['item', 'get', itemId, '--format', 'json', ...(targetVault ? ['--vault', targetVault] : []), ...this.accountArgs()];
    const detail = JSON.parse(await this.runOp(args)) as RawOpItemDetail;
    const { vaultRefName, itemRefName } = resolveDetailRefNames(detail, itemId, targetVault);
    return (detail.fields ?? []).filter(isNamedOpField).map((field) => mapRawOpField(field, vaultRefName, itemRefName));
  }

  async resolveReferences(refs: Record<string, string>): Promise<Record<string, string>> {
    const entries = Object.entries(refs);
    if (entries.length === 0) return {};
    const nonce = randomBytes(16).toString('hex');
    const { template, keys } = buildOpInjectTemplate(refs, nonce);
    const stdout = await this.runOp(['inject', ...this.accountArgs()], { stdin: template, timeoutMs: DEFAULT_TIMEOUT_MS });
    return parseOpInjectOutput(stdout, keys, nonce);
  }

  private async editExistingSecretItem(input: UpsertEnvSecretInput, vaultId: string, fieldLabel: string): Promise<UpsertEnvSecretResult> {
    const itemId = input.itemId?.trim() ?? '';
    const existingRaw = await this.runOp(['item', 'get', itemId, '--vault', vaultId, '--format', 'json', '--reveal', ...this.accountArgs()]);
    const existing = JSON.parse(existingRaw) as RawOpItemDetail;
    const fields = [...(existing.fields ?? [])];
    if (hasPasskeyField(fields)) {
      throw new Error('Refusing to edit a 1Password item containing a passkey via JSON template.');
    }
    const slug = slugifyFieldId(fieldLabel);
    const targetIndex = fields.findIndex((field) => field.label?.toLowerCase() === fieldLabel.toLowerCase() || field.id?.toLowerCase() === slug);
    if (targetIndex >= 0) {
      fields[targetIndex] = { ...fields[targetIndex], value: input.value };
    } else {
      fields.push({ id: slug, label: fieldLabel, type: 'CONCEALED', value: input.value });
    }
    const editedRaw = await this.runOp(['item', 'edit', itemId, '--vault', vaultId, '--format', 'json', ...this.accountArgs()], {
      stdin: JSON.stringify({ ...existing, fields }),
    });
    const edited = JSON.parse(editedRaw) as RawOpItemDetail;
    return this.buildUpsertResult(edited, vaultId, existing.vault?.name ?? vaultId, existing.title ?? itemId, fieldLabel, itemId);
  }

  private async createSecretItem(input: UpsertEnvSecretInput, vaultId: string, fieldLabel: string): Promise<UpsertEnvSecretResult> {
    const title = input.itemTitle?.trim() || fieldLabel;
    const payload = JSON.stringify({
      title,
      category: 'API_CREDENTIAL',
      fields: [{ id: slugifyFieldId(fieldLabel), label: fieldLabel, type: 'CONCEALED', value: input.value }],
    });
    // Pass JSON payload strictly through stdin so secret values never appear in argv.
    const createdRaw = await this.runOp(['item', 'create', '-', '--vault', vaultId, '--format', 'json', ...this.accountArgs()], { stdin: payload });
    const created = JSON.parse(createdRaw) as RawOpItemDetail;
    return this.buildUpsertResult(created, vaultId, vaultId, title, fieldLabel, '');
  }

  private buildUpsertResult(
    item: RawOpItemDetail,
    fallbackVaultId: string,
    fallbackVaultName: string,
    fallbackTitle: string,
    fieldLabel: string,
    fallbackItemId: string,
  ): UpsertEnvSecretResult {
    const resolvedField = (item.fields ?? []).find((field) => field.label?.toLowerCase() === fieldLabel.toLowerCase());
    const vaultName = item.vault?.name ?? fallbackVaultName;
    const itemTitle = item.title ?? fallbackTitle;
    return {
      itemId: item.id ?? fallbackItemId,
      itemTitle,
      vaultId: item.vault?.id ?? fallbackVaultId,
      vaultName,
      fieldLabel,
      reference: resolvedField?.reference?.trim() || formatOnePasswordReference(vaultName, itemTitle, fieldLabel),
    };
  }

  async upsertSecret(input: UpsertEnvSecretInput): Promise<UpsertEnvSecretResult> {
    const vaultId = input.vaultId.trim();
    if (!vaultId) throw new Error('Target vaultId is required to save a secret in 1Password.');
    const fieldLabel = input.fieldLabel.trim();
    if (!fieldLabel) throw new Error('Target field label is required to save a secret in 1Password.');
    return input.itemId?.trim() ? this.editExistingSecretItem(input, vaultId, fieldLabel) : this.createSecretItem(input, vaultId, fieldLabel);
  }

  async listLoginMetadata(vaultId?: string): Promise<WebLoginCandidate[]> {
    const targetVault = vaultId?.trim() || this.config.default_vault?.trim();
    const args = ['item', 'list', '--categories', 'Login', '--format', 'json', ...(targetVault ? ['--vault', targetVault] : []), ...this.accountArgs()];
    const stdout = await this.runOp(args);
    return parseJsonArray<RawOpItemSummary>(stdout)
      .map(mapLoginCandidate)
      .filter((entry): entry is WebLoginCandidate => entry !== null);
  }

  async getLoginCredentials(itemId: string, vaultId?: string): Promise<WebLoginCredentials> {
    const targetVault = vaultId?.trim() || this.config.default_vault?.trim();
    const args = ['item', 'get', itemId, '--format', 'json', '--reveal', ...(targetVault ? ['--vault', targetVault] : []), ...this.accountArgs()];
    const stdout = await this.runOp(args);
    const detail = JSON.parse(stdout) as RawOpItemDetail;
    const fields = detail.fields ?? [];
    const username = extractItemFieldString(
      fields,
      (field) => field.purpose === 'USERNAME' || field.id === 'username' || field.label?.toLowerCase() === 'username',
    );
    const password = extractItemFieldString(
      fields,
      (field) => field.purpose === 'PASSWORD' || field.id === 'password' || field.label?.toLowerCase() === 'password',
    );
    const otpField = fields.find((field) => String(field.type ?? '').toUpperCase() === 'OTP');
    const totp = typeof otpField?.totp === 'string' && otpField.totp.trim() ? otpField.totp.trim() : undefined;
    return {
      itemId: detail.id ?? itemId,
      username,
      password,
      ...(totp ? { totp } : {}),
    };
  }

  async createLogin(input: CreateWebLoginInput): Promise<WebLoginCandidate> {
    const targetVault = input.vaultId?.trim() || this.config.default_vault?.trim();
    const payload = JSON.stringify({
      title: input.title.trim(),
      category: 'LOGIN',
      urls: [{ primary: true, href: input.url.trim() }],
      fields: [
        { id: 'username', type: 'STRING', purpose: 'USERNAME', label: 'username', value: input.username },
        { id: 'password', type: 'CONCEALED', purpose: 'PASSWORD', label: 'password', value: input.password },
      ],
    });
    const args = ['item', 'create', '-', '--format', 'json', ...(targetVault ? ['--vault', targetVault] : []), ...this.accountArgs()];
    const stdout = await this.runOp(args, { stdin: payload });
    const created = JSON.parse(stdout) as RawOpItemDetail;
    const candidate = mapLoginCandidate({
      ...created,
      // biome-ignore lint/style/useNamingConvention: 1Password CLI JSON payload uses snake_case field names.
      additional_information: input.username,
      urls: created.urls?.length ? created.urls : [{ primary: true, href: input.url.trim() }],
    });
    if (!candidate) {
      throw new Error('1Password CLI did not return an item ID for the created login.');
    }
    return candidate;
  }

  generatePassword(recipe?: PasswordRecipe): string {
    return generateStrongPassword(recipe);
  }
}
