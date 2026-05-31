import type { LookupAddress } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { BadRequestException, Injectable } from '@nestjs/common';
import type { DeepPartial } from 'typeorm';
import { isRemoteMcpTransport, McpTransport, normalizeMcpTransport } from '@/server/shared/enums/tools/mcp-transport.enum';
import type { McpEntity } from '../entities/mcp.entity';

const ALLOWLIST_ENV = 'LILKA_MCP_STDIO_ALLOWLIST';
const ALLOW_PRIVATE_NETWORKS_ENV = 'LILKA_MCP_ALLOW_PRIVATE_NETWORKS';
const ENV_KEY_PATTERN = /^[A-Z_][A-Z0-9_]*$/;
const DENIED_ENV_KEYS = new Set(['PATH', 'NODE_OPTIONS', 'LD_PRELOAD', 'LD_LIBRARY_PATH', 'DYLD_INSERT_LIBRARIES', 'DYLD_LIBRARY_PATH']);
const ALLOWED_ENV_KEY_PATTERNS = [
  /^MCP_[A-Z0-9_]+$/,
  /^[A-Z0-9_]+_API_KEY$/,
  /^[A-Z0-9_]+_TOKEN$/,
  /^[A-Z0-9_]+_SECRET$/,
  /^[A-Z0-9_]+_KEY$/,
  /^[A-Z0-9_]+_URL$/,
  /^[A-Z0-9_]+_BASE_URL$/,
  /^[A-Z0-9_]+_ENDPOINT$/,
  /^[A-Z0-9_]+_HOST$/,
];

const PRIVATE_HOSTS = new Set(['localhost', 'localhost.localdomain', '0.0.0.0', '127.0.0.1', '::1']);

type McpConfig = Partial<Pick<McpEntity, 'transport' | 'command' | 'args' | 'url' | 'envData'>>;
type McpConfigInput = McpConfig | DeepPartial<McpEntity>;

@Injectable()
export class McpSecurityPolicyService {
  validateConfig(config: McpConfigInput): McpConfigInput {
    const mcpConfig = config as McpConfig;
    const transport = normalizeMcpTransport(mcpConfig.transport);
    if (mcpConfig.transport === McpTransport.STDIO) {
      return { ...config, ...this.validateStdioConfig(mcpConfig) };
    }

    if (transport === McpTransport.STREAMABLE_HTTP) {
      return { ...config, ...this.validateRemoteConfig({ ...mcpConfig, transport: McpTransport.STREAMABLE_HTTP }) };
    }

    return config;
  }

  async validateConfigWithResolvedHost(config: McpConfigInput): Promise<McpConfigInput> {
    const validated = this.validateConfig(config);
    const mcpConfig = validated as McpConfig;

    if (isRemoteMcpTransport(mcpConfig.transport) && mcpConfig.url && !this.privateNetworksAllowed()) {
      const url = new URL(mcpConfig.url);
      await this.assertResolvedHostAllowed(url.hostname);
    }

    return validated;
  }

  buildStdioEnvironment(envData?: Record<string, string>): Record<string, string> | undefined {
    if (!envData) return undefined;

    const sanitized: Record<string, string> = {};
    for (const [key, value] of Object.entries(envData)) {
      if (!this.isAllowedEnvKey(key)) {
        throw new BadRequestException(`MCP env key "${key}" is not allowed`);
      }
      if (value.includes('\0')) {
        throw new BadRequestException(`MCP env key "${key}" contains an invalid value`);
      }
      sanitized[key] = value;
    }

    return sanitized;
  }

  private validateStdioConfig(config: McpConfig): McpConfig {
    if (!config.command) {
      throw new BadRequestException('MCP stdio transport requires a command');
    }

    const command = this.normalizeCommand(config.command);
    const allowedCommands = this.getAllowedCommands();
    if (!allowedCommands.has(command)) {
      throw new BadRequestException(`MCP stdio command "${command}" is not allowed`);
    }

    return {
      ...config,
      command,
      envData: this.buildStdioEnvironment(config.envData),
    };
  }

  private validateRemoteConfig(config: McpConfig): McpConfig {
    if (!config.url) {
      throw new BadRequestException('MCP remote transport requires a URL');
    }

    let url: URL;
    try {
      url = new URL(config.url);
    } catch {
      throw new BadRequestException('MCP remote URL is invalid');
    }

    if (url.protocol !== 'https:') {
      throw new BadRequestException('MCP remote URL must use https');
    }
    if (url.username || url.password) {
      throw new BadRequestException('MCP remote URL must not include credentials');
    }

    if (!this.privateNetworksAllowed() && this.isPrivateHost(url.hostname)) {
      throw new BadRequestException('MCP remote URL host is not allowed');
    }

    return { ...config, url: url.toString() };
  }

  private normalizeCommand(command: string): string {
    const trimmed = command.trim();
    if (!trimmed || trimmed.includes('/') || trimmed.includes('\\')) {
      throw new BadRequestException('MCP stdio command must be an allowlisted executable name');
    }
    return trimmed;
  }

  private isAllowedEnvKey(key: string): boolean {
    return !DENIED_ENV_KEYS.has(key) && ENV_KEY_PATTERN.test(key) && ALLOWED_ENV_KEY_PATTERNS.some((pattern) => pattern.test(key));
  }

  private getAllowedCommands(): Set<string> {
    return new Set(
      (process.env[ALLOWLIST_ENV] ?? '')
        .split(',')
        .map((command) => command.trim())
        .filter(Boolean),
    );
  }

  private privateNetworksAllowed(): boolean {
    return process.env[ALLOW_PRIVATE_NETWORKS_ENV] === 'true';
  }

  private isPrivateHost(hostname: string): boolean {
    const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (PRIVATE_HOSTS.has(normalized) || normalized.endsWith('.localhost') || normalized.endsWith('.local') || normalized.endsWith('.internal')) return true;

    const octets = normalized.split('.').map((part) => Number(part));
    if (octets.length === 4 && octets.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) {
      const [first, second] = octets;
      return (
        first === 0 ||
        first === 10 ||
        first === 127 ||
        (first === 100 && second >= 64 && second <= 127) ||
        (first === 172 && second >= 16 && second <= 31) ||
        (first === 192 && second === 168) ||
        (first === 169 && second === 254) ||
        first >= 224
      );
    }

    return normalized === '::' || normalized.includes('::ffff:') || normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80');
  }

  private async assertResolvedHostAllowed(hostname: string): Promise<void> {
    let addresses: LookupAddress[];
    try {
      addresses = await lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new BadRequestException('MCP remote URL host could not be resolved');
    }

    if (addresses.some((address) => this.isPrivateHost(address.address))) {
      throw new BadRequestException('MCP remote URL host resolves to a private address');
    }
  }
}
