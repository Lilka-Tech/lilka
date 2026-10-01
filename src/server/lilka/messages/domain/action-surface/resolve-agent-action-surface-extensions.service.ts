import { dirname, join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { ActionSurfaceExtensionBinding } from '@/server/lilka/plugins/domain/action-surface/action-surface-extension.types';
import { DeclarativeManifestSchema } from '@/server/lilka/plugins/domain/action-surface/declarative-action-surface-manifest.schema';
import { PluginEntity } from '@/server/lilka/plugins/domain/entities/plugin.entity';
import { PluginAgentBindingEntity } from '@/server/lilka/plugins/domain/entities/plugin-agent-binding.entity';
import { PluginComponentEntity } from '@/server/lilka/plugins/domain/entities/plugin-component.entity';
import { PluginVersionEntity } from '@/server/lilka/plugins/domain/entities/plugin-version.entity';

@Injectable()
export class ResolveAgentActionSurfaceExtensionsService {
  constructor(
    @InjectRepository(PluginAgentBindingEntity) private readonly bindings: Repository<PluginAgentBindingEntity>,
    @InjectRepository(PluginComponentEntity) private readonly components: Repository<PluginComponentEntity>,
    @InjectRepository(PluginEntity) private readonly plugins: Repository<PluginEntity>,
    @InjectRepository(PluginVersionEntity) private readonly versions: Repository<PluginVersionEntity>,
  ) {}

  async resolve(agentId: string): Promise<ActionSurfaceExtensionBinding[]> {
    const rows = await this.bindings.find({ where: { agentId, active: true } });
    if (!rows.length) return [];
    const bindings: ActionSurfaceExtensionBinding[] = [];
    for (const binding of rows) {
      const [component, plugin] = await Promise.all([
        this.components.findOne({ where: { id: binding.componentId } }),
        this.plugins.findOne({ where: { id: binding.pluginId } }),
      ]);
      if (!component || component.kind !== 'action_surface' || !component.projectionId) continue;
      if (!plugin || plugin.status !== 'active' || !plugin.trusted) continue;
      const parsed = DeclarativeManifestSchema.safeParse(component.config?.manifest);
      if (!parsed.success) continue;
      const version = await this.versions.findOne({ where: { id: component.versionId } });
      const componentDir =
        version?.storagePath && component.sourcePath ? dirname(join(version.storagePath, component.sourcePath)) : null;
      bindings.push({
        manifest: parsed.data,
        componentDir,
        workspaceRoot: version?.storagePath ?? null,
      });
    }
    return bindings;
  }
}
