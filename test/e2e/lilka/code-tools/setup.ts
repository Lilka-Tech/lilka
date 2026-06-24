import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { createE2EApp, e2eModules } from '../setup';
import { ToolRegistryAdapter } from '@/server/lilka/tools/outbound/adapters/tool-registry.adapter';
import type { ToolDefinition } from '@/server/lilka/tools/domain/types/tool.types';

export let app: INestApplication;
export let toolRegistry: ToolRegistryAdapter;
export const FIXTURES_DIR = path.join(__dirname, 'fixtures');

export async function setupCodeToolsE2E() {
  const result = await createE2EApp([
    e2eModules.tools,
    e2eModules.filesystem,
    e2eModules.providers,
    e2eModules.models,
    e2eModules.skills,
  ]);
  app = result.app;
  toolRegistry = app.get(ToolRegistryAdapter);
  
  await fs.mkdir(FIXTURES_DIR, { recursive: true });
}

export async function teardownCodeToolsE2E() {
  if (app) {
    await app.close();
  }
}

export async function createFixture(filename: string, content: string): Promise<string> {
  const filePath = path.join(FIXTURES_DIR, filename);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf8');
  return filePath;
}

export async function removeFixture(filename: string): Promise<void> {
  const filePath = path.join(FIXTURES_DIR, filename);
  try {
    await fs.rm(filePath, { force: true, recursive: true });
  } catch (e) {}
}

export function getTool(name: string): ToolDefinition {
  const tool = toolRegistry.get(name);
  if (!tool) throw new Error(`Tool ${name} not found`);
  return tool;
}
