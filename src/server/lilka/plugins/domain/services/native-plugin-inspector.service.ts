import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { parse as parseYaml } from 'yaml';
import type { NativePluginComponentDescriptor, NativePluginFormat, NativePluginInspection, PluginDiagnostic } from '../plugin.types';

type JsonObject = Record<string, unknown>;

@Injectable()
export class NativePluginInspectorService {
  async inspect(root: string, requestedFormat?: NativePluginFormat): Promise<NativePluginInspection> {
    const available = await this.detectFormats(root);
    if (available.length === 0) throw new Error('No Codex or Claude plugin manifest was found');
    if (!requestedFormat && available.length > 1) throw new Error('Both Codex and Claude manifests exist; select a format explicitly');
    const format = requestedFormat ?? available[0];
    if (!available.includes(format)) throw new Error(`Selected ${format} manifest was not found`);

    const manifestPath = format === 'codex' ? '.codex-plugin/plugin.json' : '.claude-plugin/plugin.json';
    const manifest = await this.readJson(path.join(root, manifestPath));
    const name = this.requiredString(manifest.name, 'manifest.name');
    const version = typeof manifest.version === 'string' && manifest.version.trim() ? manifest.version.trim() : '0.0.0';
    const namespace = this.slug(name);
    const diagnostics: PluginDiagnostic[] = [];
    const components: NativePluginComponentDescriptor[] = [];

    await this.inspectSkills(root, namespace, manifest, components, diagnostics);
    await this.inspectMcps(root, namespace, manifest, components, diagnostics);
    await this.inspectUnsupported(root, namespace, format, components);

    if (components.length === 0) diagnostics.push({ code: 'plugin.empty', severity: 'warning', message: 'No plugin components were discovered' });
    return {
      format,
      name,
      version,
      description: typeof manifest.description === 'string' ? manifest.description : '',
      license: typeof manifest.license === 'string' ? manifest.license : null,
      manifestPath,
      components,
      diagnostics,
    };
  }

  private async detectFormats(root: string): Promise<NativePluginFormat[]> {
    const candidates: Array<[NativePluginFormat, string]> = [
      ['codex', '.codex-plugin/plugin.json'],
      ['claude', '.claude-plugin/plugin.json'],
    ];
    const found: NativePluginFormat[] = [];
    for (const [format, relative] of candidates) if (await this.isFile(path.join(root, relative))) found.push(format);
    return found;
  }

  private async inspectSkills(
    root: string,
    namespace: string,
    manifest: JsonObject,
    output: NativePluginComponentDescriptor[],
    diagnostics: PluginDiagnostic[],
  ) {
    const configured = this.stringList(manifest.skills);
    const roots = configured.length > 0 ? configured : ['skills'];
    for (const relativeRoot of roots) {
      const skillRoot = this.resolveContained(root, relativeRoot);
      if (!(await this.isDirectory(skillRoot))) continue;
      for (const entry of await fs.readdir(skillRoot, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const relative = path.posix.join(relativeRoot.replaceAll('\\', '/'), entry.name, 'SKILL.md');
        const absolute = this.resolveContained(root, relative);
        if (!(await this.isFile(absolute))) continue;
        const content = await fs.readFile(absolute, 'utf8');
        const metadata = this.readFrontmatter(content, diagnostics, relative);
        const name = typeof metadata.name === 'string' ? metadata.name : entry.name;
        output.push({
          ref: `skill:${this.slug(name)}`,
          namespace: `${namespace}/skill/${this.slug(name)}`,
          kind: 'skill',
          name,
          description: typeof metadata.description === 'string' ? metadata.description : '',
          sourcePath: relative,
          compatibility: 'supported',
          config: {},
          requiredSecrets: [],
        });
      }
    }
  }

  private async inspectMcps(root: string, namespace: string, manifest: JsonObject, output: NativePluginComponentDescriptor[], diagnostics: PluginDiagnostic[]) {
    let servers = this.record(manifest.mcpServers);
    const configuredPath = typeof manifest.mcp === 'string' ? manifest.mcp : '.mcp.json';
    const absolute = this.resolveContained(root, configuredPath);
    if (Object.keys(servers).length === 0 && (await this.isFile(absolute))) {
      const mcpFile = await this.readJson(absolute);
      servers = this.record(mcpFile.mcpServers ?? mcpFile);
    }
    for (const [name, raw] of Object.entries(servers)) {
      const config = this.record(raw);
      const rawEnv = this.record(config.env);
      const requiredSecrets = Object.values(rawEnv)
        .filter((value): value is string => typeof value === 'string')
        .flatMap((value) => [...value.matchAll(/\$\{([A-Z][A-Z0-9_]*)\}/g)].map((match) => match[1]));
      const embeddedSecretKeys = Object.entries(rawEnv)
        .filter(([, value]) => typeof value === 'string' && value.length > 0 && !/^\$\{[A-Z][A-Z0-9_]*\}$/.test(value))
        .map(([key]) => key);
      const transport = typeof config.url === 'string' ? 'http' : 'stdio';
      const validTransport = transport === 'http' ? /^https?:\/\//.test(String(config.url)) : typeof config.command === 'string' && config.command.length > 0;
      const valid = validTransport && embeddedSecretKeys.length === 0;
      if (!valid) diagnostics.push({ code: 'mcp.invalid-config', severity: 'error', message: `MCP ${name} has no valid command or URL`, path: configuredPath });
      if (embeddedSecretKeys.length > 0)
        diagnostics.push({
          code: 'mcp.embedded-secret',
          severity: 'error',
          message: `MCP ${name} embeds environment values; use \${NAME} references: ${embeddedSecretKeys.join(', ')}`,
          path: configuredPath,
        });
      output.push({
        ref: `mcp:${this.slug(name)}`,
        namespace: `${namespace}/mcp/${this.slug(name)}`,
        kind: 'mcp',
        name,
        description: typeof config.description === 'string' ? config.description : '',
        sourcePath: (await this.isFile(absolute)) ? configuredPath : null,
        compatibility: valid ? 'supported' : 'invalid',
        config: {
          ...config,
          env: Object.fromEntries(
            Object.entries(rawEnv).map(([key, value]) => [key, typeof value === 'string' && /^\$\{[A-Z][A-Z0-9_]*\}$/.test(value) ? value : '']),
          ),
          transport,
        },
        requiredSecrets: [...new Set(requiredSecrets)].sort(),
      });
    }
  }

  private async inspectUnsupported(root: string, namespace: string, format: NativePluginFormat, output: NativePluginComponentDescriptor[]) {
    const folders = format === 'claude' ? ['agents', 'hooks', 'commands', 'lsp', 'monitors'] : ['apps'];
    for (const folder of folders) {
      if (!(await this.isDirectory(path.join(root, folder)))) continue;
      output.push({
        ref: `${folder}:unsupported`,
        namespace: `${namespace}/${folder}`,
        kind: this.toKind(folder),
        name: folder,
        description: 'Discovered but not executable in plugin v1',
        sourcePath: folder,
        compatibility: 'unsupported',
        config: {},
        requiredSecrets: [],
      });
    }
  }

  private toKind(value: string): NativePluginComponentDescriptor['kind'] {
    return value === 'agents'
      ? 'agent'
      : value === 'hooks'
        ? 'hook'
        : value === 'commands'
          ? 'command'
          : value === 'monitors'
            ? 'monitor'
            : value === 'apps'
              ? 'app'
              : value === 'lsp'
                ? 'lsp'
                : 'unknown';
  }

  private readFrontmatter(content: string, diagnostics: PluginDiagnostic[], sourcePath: string): JsonObject {
    if (!content.startsWith('---')) return {};
    const end = content.indexOf('\n---', 3);
    if (end < 0) return {};
    try {
      return this.record(parseYaml(content.slice(3, end)));
    } catch {
      diagnostics.push({ code: 'skill.invalid-frontmatter', severity: 'warning', message: 'Skill frontmatter could not be parsed', path: sourcePath });
      return {};
    }
  }

  private resolveContained(root: string, relative: string): string {
    if (path.isAbsolute(relative)) throw new Error(`Plugin path must be relative: ${relative}`);
    const resolvedRoot = path.resolve(root);
    const resolved = path.resolve(resolvedRoot, relative);
    if (resolved !== resolvedRoot && !resolved.startsWith(`${resolvedRoot}${path.sep}`)) throw new Error(`Plugin path escapes root: ${relative}`);
    return resolved;
  }
  private async readJson(file: string): Promise<JsonObject> {
    return this.record(JSON.parse(await fs.readFile(file, 'utf8')));
  }
  private record(value: unknown): JsonObject {
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonObject) : {};
  }
  private stringList(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : typeof value === 'string' ? [value] : [];
  }
  private requiredString(value: unknown, label: string): string {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`${label} is required`);
    return value.trim();
  }
  private slug(value: string): string {
    return (
      value
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 100) || 'plugin'
    );
  }
  private async isFile(value: string) {
    try {
      return (await fs.stat(value)).isFile();
    } catch {
      return false;
    }
  }
  private async isDirectory(value: string) {
    try {
      return (await fs.stat(value)).isDirectory();
    } catch {
      return false;
    }
  }
}
