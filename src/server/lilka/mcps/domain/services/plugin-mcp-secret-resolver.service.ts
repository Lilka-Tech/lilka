import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { McpEntity } from '../entities/mcp.entity';

const SECRET_REFERENCE = /^\$\{([A-Z_][A-Z0-9_]*)\}$/;

@Injectable()
export class PluginMcpSecretResolverService {
  constructor(private readonly dataSource: DataSource) {}

  async resolve(mcp: McpEntity): Promise<Record<string, string> | undefined> {
    if (!mcp.envData || !mcp.originCapabilityId) return mcp.envData;
    const references = Object.entries(mcp.envData).flatMap(([key, value]) => {
      const match = SECRET_REFERENCE.exec(value);
      return match ? [{ key, name: match[1] }] : [];
    });
    if (references.length === 0) return mcp.envData;

    const rows = (await this.dataSource.query(
      `SELECT secret.name AS name, secret.value AS value
       FROM native_plugin_component component
       JOIN native_plugin_secret secret ON secret.pluginId = component.pluginId
       WHERE component.id = ?`,
      [mcp.originCapabilityId],
    )) as Array<{ name: string; value: string }>;
    const values = new Map(rows.map((row) => [row.name, row.value]));
    const missing = references.filter((reference) => !values.has(reference.name)).map((reference) => reference.name);
    if (missing.length > 0) throw new BadRequestException(`Required plugin secrets are not configured: ${[...new Set(missing)].join(', ')}`);

    return Object.fromEntries(
      Object.entries(mcp.envData).map(([key, value]) => {
        const match = SECRET_REFERENCE.exec(value);
        return [key, match ? (values.get(match[1]) ?? '') : value];
      }),
    );
  }
}
