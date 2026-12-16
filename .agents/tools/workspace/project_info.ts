import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineTool, z } from '@dotagents/sdk';

export default defineTool({
  name: 'project_info',
  description: 'Reads basic metadata and scripts from the active project package.json.',
  pack: 'workspace',
  readOnly: true,
  runtime: 'in-process',
  tags: ['workspace', 'project'],
  input: z.object({
    includeScripts: z.boolean().default(false).describe('Whether to include npm/bun script names.'),
  }),
  async execute(input, ctx) {
    const root = ctx.workspace.projectRoot ?? process.cwd();
    const raw = await readFile(join(root, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as { name?: string; version?: string; packageManager?: string; scripts?: Record<string, string> };
    return {
      name: pkg.name ?? null,
      version: pkg.version ?? null,
      packageManager: pkg.packageManager ?? null,
      actor: ctx.actor,
      model: ctx.model.id,
      ...(input.includeScripts ? { scriptNames: Object.keys(pkg.scripts ?? {}) } : {}),
    };
  },
});
