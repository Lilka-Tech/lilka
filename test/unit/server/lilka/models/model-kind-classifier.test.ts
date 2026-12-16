import { describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cloneGlobalHooksDirectory } from '@/server/lilka/hooks/application/services/dotagents-hook-loader.service';
import { classifyModelInteractionKind } from '@/server/lilka/models/domain/services/model-kind-classifier';
import { cloneGlobalToolsDirectory } from '@/server/lilka/tools/application/services/dotagents-tool-files.service';
import { ProviderName } from '@/server/shared/enums/ai/provider-name.enum';

describe('classifyModelInteractionKind', () => {
  it('classifies generative, choice (Jev), embedding, and transcription models cleanly', () => {
    expect(classifyModelInteractionKind('claude-sonnet-4-5', ProviderName.ANTHROPIC)).toBe('generative');
    expect(classifyModelInteractionKind('gpt-5', ProviderName.OPENAI)).toBe('generative');
    expect(classifyModelInteractionKind('jev-latest', ProviderName.TYPESAFE)).toBe('choice');
    expect(classifyModelInteractionKind('typesafe/jev-mini', ProviderName.OPENROUTER)).toBe('choice');
    expect(classifyModelInteractionKind('nomic-embed-text', ProviderName.OLLAMA)).toBe('embedding');
    expect(classifyModelInteractionKind('text-embedding-3-small', ProviderName.OPENAI)).toBe('embedding');
    expect(classifyModelInteractionKind('mxbai-embed-large', ProviderName.OLLAMA)).toBe('embedding');
    expect(classifyModelInteractionKind('bge-m3', ProviderName.OLLAMA)).toBe('embedding');
    expect(classifyModelInteractionKind('base', ProviderName.WHISPER_LOCAL)).toBe('transcription');
    expect(classifyModelInteractionKind('whisper-1', ProviderName.OPENAI)).toBe('transcription');
    expect(classifyModelInteractionKind('whisper-large-v3', ProviderName.GROQ)).toBe('transcription');
    expect(classifyModelInteractionKind('gpt-4o-transcribe', ProviderName.OPENAI)).toBe('transcription');
  });
});

describe('literal cloning of tools and hooks (no re-exports, no .extend())', () => {
  it('copies hook packs, standalone hooks, and tools physically from user root into project root without re-exports or .extend()', async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), 'lilka-literal-clone-'));
    try {
      const userAgents = join(tempRoot, 'user-agents');
      const projectAgents = join(tempRoot, 'project-agents');
      await mkdir(join(userAgents, 'hooks', 'default-safety'), { recursive: true });
      await mkdir(join(userAgents, 'hooks', 'session_end'), { recursive: true });
      await mkdir(join(userAgents, 'tools', 'git'), { recursive: true });

      const indexCode = `import { defineHookPack } from '@dotagents/sdk';\nexport default defineHookPack({ name: 'default-safety', hooks: [] });\n`;
      const auditCode = `import { defineHook } from '@dotagents/sdk';\nexport default defineHook({ name: 'audit', event: 'session_end', async run() {} });\n`;
      const toolCode = `import { defineTool, z } from '@dotagents/sdk';\nexport default defineTool({ name: 'git_quick_status', description: 'status', pack: 'git', input: z.object({}), async execute() { return {}; } });\n`;

      await writeFile(join(userAgents, 'hooks', 'default-safety', 'index.ts'), indexCode, 'utf8');
      await writeFile(join(userAgents, 'hooks', 'session_end', 'audit.ts'), auditCode, 'utf8');
      await writeFile(join(userAgents, 'tools', 'git', 'git_quick_status.ts'), toolCode, 'utf8');

      const hooksResult = await cloneGlobalHooksDirectory(userAgents, projectAgents, { overwriteExisting: false });
      const toolsResult = await cloneGlobalToolsDirectory(userAgents, projectAgents, { overwriteExisting: false });
      expect(hooksResult).toEqual({ packs: 2, files: 2 });
      expect(toolsResult).toEqual({ packs: 1, files: 1 });

      const copiedIndex = await readFile(join(projectAgents, 'hooks', 'default-safety', 'index.ts'), 'utf8');
      const copiedAudit = await readFile(join(projectAgents, 'hooks', 'session_end', 'audit.ts'), 'utf8');
      const copiedTool = await readFile(join(projectAgents, 'tools', 'git', 'git_quick_status.ts'), 'utf8');
      expect(copiedIndex).toBe(indexCode);
      expect(copiedAudit).toBe(auditCode);
      expect(copiedTool).toBe(toolCode);
      for (const content of [copiedIndex, copiedAudit, copiedTool]) {
        expect(content).not.toMatch(/export\s+\{\s*default\s*\}\s+from\s+['"]@agents\//);
        expect(content).not.toMatch(/\.extend\s*\(/);
      }
    } finally {
      await rm(tempRoot, { recursive: true, force: true });
    }
  });
});
