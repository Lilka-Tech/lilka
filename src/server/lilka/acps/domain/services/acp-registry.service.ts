import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type {
  AcpCustomRegistryAgent,
  AcpRegistryAgent,
  AcpRegistryCatalog,
  AcpRegistryCatalogEntry,
  AcpRegistryDocument,
  ResolvedAcpInstallSpec,
} from '../types/acp-registry.types';
import { commandExists, resolveAcpPlatformKey } from './acp-platform.service';

const REGISTRY_URL = 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const KIRO_CUSTOM_AGENT: AcpCustomRegistryAgent = {
  id: 'kiro-cli',
  name: 'Kiro',
  version: 'latest',
  description: 'Agente de código da AWS com suporte nativo a ACP via kiro-cli acp.',
  website: 'https://kiro.dev/docs/cli/acp',
  authors: ['AWS'],
  license: 'proprietary',
  featured: true,
  distributionType: 'path',
  pathCommand: 'kiro-cli',
  pathArgs: ['acp'],
};

@Injectable()
export class AcpRegistryService {
  private cachedDocument: AcpRegistryDocument | null = null;
  private cachedAt = 0;

  constructor(
    @InjectPinoLogger(AcpRegistryService.name)
    private readonly logger: PinoLogger,
  ) {}

  getCustomAgents(): AcpCustomRegistryAgent[] {
    return [KIRO_CUSTOM_AGENT];
  }

  async fetchRegistry(): Promise<AcpRegistryDocument> {
    const now = Date.now();
    if (this.cachedDocument && now - this.cachedAt < CACHE_TTL_MS) {
      return this.cachedDocument;
    }

    try {
      const response = await fetch(REGISTRY_URL, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) {
        throw new Error(`Registry HTTP ${response.status}`);
      }
      const document = (await response.json()) as AcpRegistryDocument;
      this.cachedDocument = document;
      this.cachedAt = now;
      this.logger.info(`ACP registry loaded (${document.agents.length} agents)`);
      return document;
    } catch (error) {
      this.logger.warn(`Failed to fetch ACP registry: ${error instanceof Error ? error.message : String(error)}`);
      if (this.cachedDocument) return this.cachedDocument;
      return { version: 'fallback', agents: [] };
    }
  }

  async listCatalog(installedRegistryIds: Map<string, string>): Promise<AcpRegistryCatalog> {
    const document = await this.fetchRegistry();
    const customById = new Map(this.getCustomAgents().map((agent) => [agent.id, agent]));
    const seen = new Set<string>();
    const entries: AcpRegistryCatalogEntry[] = [];

    for (const custom of this.getCustomAgents()) {
      seen.add(custom.id);
      entries.push({
        ...custom,
        featured: Boolean(custom.featured),
        distributionType: custom.distributionType,
        installedProviderId: installedRegistryIds.get(custom.id),
      });
    }

    for (const agent of document.agents) {
      if (seen.has(agent.id)) continue;
      seen.add(agent.id);
      entries.push({
        ...agent,
        featured: customById.has(agent.id),
        distributionType: this.inferDistributionType(agent),
        installedProviderId: installedRegistryIds.get(agent.id),
      });
    }

    return {
      version: document.version,
      agents: entries.sort((a, b) => {
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        return a.name.localeCompare(b.name);
      }),
    };
  }

  async resolveInstallSpec(registryId: string): Promise<ResolvedAcpInstallSpec> {
    const custom = this.getCustomAgents().find((agent) => agent.id === registryId);
    if (custom) {
      return this.resolveCustomAgent(custom);
    }

    const document = await this.fetchRegistry();
    const agent = document.agents.find((entry) => entry.id === registryId);
    if (!agent) {
      throw new Error(`Agente ACP "${registryId}" não encontrado no registry.`);
    }

    if (agent.distribution?.npx) {
      const npx = agent.distribution.npx;
      return {
        registryId: agent.id,
        name: agent.name,
        version: agent.version,
        command: 'npx',
        args: ['-y', npx.package, ...(npx.args ?? [])],
        envData: npx.env ?? {},
        distributionType: 'npx',
      };
    }

    if (agent.distribution?.binary) {
      const platform = resolveAcpPlatformKey();
      const platformSpec = agent.distribution.binary[platform];
      if (!platformSpec) {
        throw new Error(`Agente "${agent.name}" não possui binário para ${platform}.`);
      }
      return {
        registryId: agent.id,
        name: agent.name,
        version: agent.version,
        command: platformSpec.cmd,
        args: platformSpec.args ?? [],
        envData: platformSpec.env ?? {},
        distributionType: 'binary',
      };
    }

    throw new Error(`Agente "${agent.name}" não possui distribuição suportada.`);
  }

  getBinaryPlatformSpec(_registryId: string, agent: AcpRegistryAgent) {
    const platform = resolveAcpPlatformKey();
    const platformSpec = agent.distribution?.binary?.[platform];
    if (!platformSpec) {
      throw new Error(`Agente "${agent.name}" não possui binário para ${platform}.`);
    }
    return platformSpec;
  }

  async findRegistryAgent(registryId: string): Promise<AcpRegistryAgent | AcpCustomRegistryAgent | null> {
    const custom = this.getCustomAgents().find((agent) => agent.id === registryId);
    if (custom) return custom;
    const document = await this.fetchRegistry();
    return document.agents.find((agent) => agent.id === registryId) ?? null;
  }

  private resolveCustomAgent(custom: AcpCustomRegistryAgent): ResolvedAcpInstallSpec {
    if (custom.distributionType !== 'path') {
      throw new Error(`Agente custom "${custom.id}" com distribuição inválida.`);
    }
    const command = custom.pathCommand;
    if (!command) {
      throw new Error(`Agente custom "${custom.id}" sem comando configurado.`);
    }
    if (!commandExists(command)) {
      throw new Error(`Comando "${command}" não encontrado no PATH. Instale o Kiro CLI antes de continuar: https://kiro.dev/docs/cli/acp`);
    }
    return {
      registryId: custom.id,
      name: custom.name,
      version: custom.version,
      command,
      args: custom.pathArgs ?? [],
      envData: {},
      distributionType: 'path',
    };
  }

  private inferDistributionType(agent: AcpRegistryAgent): 'npx' | 'binary' | 'path' | 'unsupported' {
    if (agent.distribution?.npx) return 'npx';
    if (agent.distribution?.binary) return 'binary';
    return 'unsupported';
  }
}
