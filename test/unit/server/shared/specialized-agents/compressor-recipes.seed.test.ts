import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CONTEXT_COMPRESSOR_IO_PROFILE_V1 } from '@/server/lilka/agents/outbound/seed/context-compressor-agent.seed';
import { AgentIoProfileSchema } from '@/server/shared/specialized-agents/agent-io-profile.schema';

type Recipe = {
  id: string;
  agent: {
    toolRefs: string[];
    toolBindings?: Record<string, unknown>;
    ioProfile?: unknown;
    modelPolicy: { requirements: { supportsTools: boolean; outputContract?: unknown } };
  };
};

const fixturePath = resolve(process.cwd(), 'test/fixtures/agents/context-compressor-recipes-a01-a03.json');
const manifest = JSON.parse(readFileSync(fixturePath, 'utf8')) as { manifestVersion: number; recipes: Recipe[] };

describe('context compressor A01-A03 recipe seeds', () => {
  it('keeps one legacy baseline and two valid optional v1 profiles', () => {
    expect(manifest.manifestVersion).toBe(1);
    expect(manifest.recipes.map((recipe) => recipe.id)).toEqual(['A01', 'A02', 'A03']);
    expect(manifest.recipes[0]?.agent.ioProfile).toBeUndefined();
    for (const recipe of manifest.recipes.slice(1)) {
      expect(AgentIoProfileSchema.parse(recipe.agent.ioProfile)).toEqual(CONTEXT_COMPRESSOR_IO_PROFILE_V1);
      expect(recipe.agent.modelPolicy.requirements.outputContract).toEqual({ id: 'context-compression', version: 1 });
    }
  });

  it('declares A03 auth by reference without exporting credential values or ScaleDown', () => {
    const a03 = manifest.recipes.find((recipe) => recipe.id === 'A03');
    expect(a03?.agent.toolRefs).toEqual(['http_request']);
    expect(a03?.agent.toolBindings).toEqual({
      http_request: {
        version: 1,
        auth: [
          {
            ref: 'compressorApiToken',
            target: { kind: 'header', name: 'Authorization', scheme: 'bearer' },
          },
        ],
      },
    });
    const exported = JSON.stringify(manifest);
    expect(exported).not.toMatch(/secret|tokenValue|apiKey|ScaleDown/i);
  });
});
