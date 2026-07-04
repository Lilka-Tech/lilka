import { Injectable } from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { z } from 'zod';
import { ConnectorService } from '../../domain/services/connector.service';
import { ConnectorRegistryService } from '../../domain/services/connector-registry.service';
import { ConnectorFormatter } from '../formatters/connector.formatter';

const providerMetaSchema = z.object({
  slug: z.string(),
  displayName: z.string(),
  icon: z.string(),
  category: z.string(),
  authMethods: z.array(z.string()),
  description: z.string(),
});

const connectorOutputSchema = z.object({
  id: z.string(),
  providerSlug: z.string(),
  displayName: z.string(),
  authMethod: z.string(),
  status: z.string(),
  accountLabel: z.string().optional(),
  providerConfig: z.record(z.string(), z.unknown()).optional(),
  oauthConnectionId: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const createConnectionInputSchema = z.object({
  providerSlug: z.string(),
  displayName: z.string(),
  authMethod: z.enum(['oauth', 'browser_session', 'api_key']),
  oauthConnectionId: z.string().optional(),
  providerConfig: z.record(z.string(), z.unknown()).optional(),
  accountLabel: z.string().optional(),
});

const updateConfigInputSchema = z.object({
  id: z.string(),
  displayName: z.string().optional(),
  providerConfig: z.record(z.string(), z.unknown()).optional(),
});

@Injectable()
@Router()
export class ConnectorRouter {
  constructor(
    private readonly connectorService: ConnectorService,
    private readonly registryService: ConnectorRegistryService,
    private readonly formatter: ConnectorFormatter,
  ) {}

  @Query({
    output: z.array(providerMetaSchema),
  })
  async listProviders() {
    return this.registryService.listAll();
  }

  @Query({
    output: z.array(connectorOutputSchema),
  })
  async listConnections() {
    const list = await this.connectorService.listConnectors();
    return this.formatter.formatMany(list);
  }

  @Query({
    input: z.object({ id: z.string() }),
    output: connectorOutputSchema.nullable(),
  })
  async getConnection(@Input() input: { id: string }) {
    const conn = await this.connectorService.getConnector(input.id);
    return conn ? this.formatter.format(conn) : null;
  }

  @Mutation({
    input: createConnectionInputSchema,
    output: connectorOutputSchema,
  })
  async createConnection(@Input() input: z.infer<typeof createConnectionInputSchema>) {
    const conn = await this.connectorService.createConnector(input);
    return this.formatter.format(conn);
  }

  @Mutation({
    input: z.object({ id: z.string() }),
    output: z.object({ success: z.boolean() }),
  })
  async deleteConnection(@Input() input: { id: string }) {
    await this.connectorService.deleteConnector(input.id);
    return { success: true };
  }

  @Mutation({
    input: z.object({ id: z.string() }),
    output: z.object({ ok: z.boolean(), error: z.string().optional() }),
  })
  async testConnection(@Input() input: { id: string }) {
    return this.connectorService.testConnection(input.id);
  }

  @Mutation({
    input: updateConfigInputSchema,
    output: connectorOutputSchema,
  })
  async updateConfig(@Input() input: z.infer<typeof updateConfigInputSchema>) {
    const { id, ...data } = input;
    const conn = await this.connectorService.updateConfig(id, data);
    return this.formatter.format(conn);
  }
}
