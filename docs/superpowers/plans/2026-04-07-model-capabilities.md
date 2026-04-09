# Model Capabilities Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add input/output modality metadata to models sourced from OpenRouter, enabling chip-based filtering in the ModelPicker.

**Architecture:** On server startup (after model seed), a new `ModelCapabilitySeed` fetches all models from OpenRouter API, matches them to local models by `{providerPrefix}/{modelName}`, and persists `inputModalities`/`outputModalities` as JSON arrays in the `ModelEntity`. The frontend reads these fields and renders toggle chips above the model list for client-side filtering.

**Tech Stack:** TypeORM (SQLite), NestJS, tRPC, Zod, React, CSS

---

## File Map

| Action | File | Responsibility |
|--------|------|----------------|
| Create | `src/server/shared/common/enums/modality.enum.ts` | Modality enum (text, image, audio, video) |
| Modify | `src/server/modules/lilka/models/domain/entities/model.entity.ts` | +3 columns: inputModalities, outputModalities, openRouterId |
| Create | `src/server/modules/lilka/models/outbound/seed/model-capability.seed.ts` | Fetches OpenRouter, matches, updates capabilities |
| Create | `src/server/modules/lilka/models/outbound/seed/configs/openrouter-provider-map.config.ts` | Maps Lilka ProviderName → OpenRouter prefix |
| Modify | `src/server/modules/lilka/models/domain/services/model.service.ts` | +updateCapabilities() method |
| Modify | `src/server/modules/lilka/models/domain/mappers/model.mapper.ts` | +inputModalities, outputModalities in DTO |
| Modify | `src/server/modules/lilka/models/inbound/dtos/model.dtos.ts` | +2 fields in ModelSchema |
| Modify | `src/server/modules/lilka/models/models.module.ts` | Register ModelCapabilitySeed |
| Modify | `src/server/modules/lilka/providers/outbound/seed/provider.seed.ts` | Call capability sync after model seed |
| Modify | `src/client/lilka/hooks/useModels.ts` | +modalities in ModelOption |
| Modify | `src/client/lilka/hooks/model-option.ts` | +modalities mapping |
| Create | `src/client/lilka/hooks/useModelFilters.ts` | Filter logic hook |
| Modify | `src/client/lilka/components/molecules/ModelPicker/ModelPicker.tsx` | +chip filter UI |
| Modify | `src/client/lilka/components/molecules/ModelPicker/ModelPicker.css` | +chip styles |

---

### Task 1: Modality Enum

**Files:**
- Create: `src/server/shared/common/enums/modality.enum.ts`
- Test: `test/lilka/unit/server/common/enums/modality.enum.test.ts`

- [ ] **Step 1: Write the test**

```typescript
// test/lilka/unit/server/common/enums/modality.enum.test.ts
import { describe, expect, it } from 'bun:test';
import { Modality } from '@/server/shared/common/enums/modality.enum';

describe('Modality', () => {
  it('has text value', () => expect(Modality.TEXT).toBe('text'));
  it('has image value', () => expect(Modality.IMAGE).toBe('image'));
  it('has audio value', () => expect(Modality.AUDIO).toBe('audio'));
  it('has video value', () => expect(Modality.VIDEO).toBe('video'));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test test/lilka/unit/server/common/enums/modality.enum.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

```typescript
// src/server/shared/common/enums/modality.enum.ts
export enum Modality {
  TEXT = 'text',
  IMAGE = 'image',
  AUDIO = 'audio',
  VIDEO = 'video',
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test test/lilka/unit/server/common/enums/modality.enum.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/server/shared/common/enums/modality.enum.ts test/lilka/unit/server/common/enums/modality.enum.test.ts
git commit -m "feat(models): add Modality enum"
```

---

### Task 2: ModelEntity — New Columns

**Files:**
- Modify: `src/server/modules/lilka/models/domain/entities/model.entity.ts`
- Test: `test/lilka/unit/server/modules/models/domain/entities/model.entity.test.ts`

- [ ] **Step 1: Write the test**

```typescript
// test/lilka/unit/server/modules/models/domain/entities/model.entity.test.ts
import { describe, expect, it } from 'bun:test';
import { ModelEntity } from '@/server/modules/lilka/models/domain/entities/model.entity';

describe('ModelEntity', () => {
  it('can be instantiated', () => {
    const entity = new ModelEntity();
    expect(entity).toBeInstanceOf(ModelEntity);
  });

  it('accepts inputModalities as string array', () => {
    const entity = new ModelEntity();
    entity.inputModalities = ['text', 'image'];
    expect(entity.inputModalities).toEqual(['text', 'image']);
  });

  it('accepts outputModalities as string array', () => {
    const entity = new ModelEntity();
    entity.outputModalities = ['text'];
    expect(entity.outputModalities).toEqual(['text']);
  });

  it('accepts openRouterId as string', () => {
    const entity = new ModelEntity();
    entity.openRouterId = 'openai/gpt-4o';
    expect(entity.openRouterId).toBe('openai/gpt-4o');
  });

  it('has nullable modality fields by default', () => {
    const entity = new ModelEntity();
    expect(entity.inputModalities).toBeUndefined();
    expect(entity.outputModalities).toBeUndefined();
    expect(entity.openRouterId).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify new tests fail**

Run: `bun test test/lilka/unit/server/modules/models/domain/entities/model.entity.test.ts`
Expected: FAIL — `inputModalities` property does not exist

- [ ] **Step 3: Add columns to ModelEntity**

```typescript
// src/server/modules/lilka/models/domain/entities/model.entity.ts
import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { ProviderEntity } from '@/server/modules/lilka/providers/domain/entities/provider.entity';

@Entity()
export class ModelEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ManyToOne(() => ProviderEntity)
  provider!: ProviderEntity;

  @Column()
  name!: string;

  @Column({ default: true })
  supportsTools!: boolean;

  @Column({ default: true })
  supportsStreaming!: boolean;

  @Column({ nullable: true })
  contextWindow?: number;

  @Column({ type: 'simple-json', nullable: true })
  inputModalities?: string[];

  @Column({ type: 'simple-json', nullable: true })
  outputModalities?: string[];

  @Column({ nullable: true })
  openRouterId?: string;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test test/lilka/unit/server/modules/models/domain/entities/model.entity.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/server/modules/lilka/models/domain/entities/model.entity.ts test/lilka/unit/server/modules/models/domain/entities/model.entity.test.ts
git commit -m "feat(models): add modality and openRouterId columns to ModelEntity"
```

---

### Task 3: OpenRouter Provider Map Config

**Files:**
- Create: `src/server/modules/lilka/models/outbound/seed/configs/openrouter-provider-map.config.ts`
- Test: `test/lilka/unit/server/modules/models/outbound/seed/configs/openrouter-provider-map.config.test.ts`

- [ ] **Step 1: Write the test**

```typescript
// test/lilka/unit/server/modules/models/outbound/seed/configs/openrouter-provider-map.config.test.ts
import { describe, expect, it } from 'bun:test';
import { ProviderName } from '@/server/shared/common/enums/provider-name.enum';
import { OPENROUTER_PROVIDER_MAP, toOpenRouterId } from '@/server/modules/lilka/models/outbound/seed/configs/openrouter-provider-map.config';

describe('OpenRouter Provider Map', () => {
  it('maps openai to openai', () => {
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.OPENAI]).toBe('openai');
  });

  it('maps anthropic to anthropic', () => {
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.ANTHROPIC]).toBe('anthropic');
  });

  it('maps google to google', () => {
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.GOOGLE]).toBe('google');
  });

  it('maps mistral to mistralai', () => {
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.MISTRAL]).toBe('mistralai');
  });

  it('maps grok to x-ai', () => {
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.GROK]).toBe('x-ai');
  });

  it('does not map local providers', () => {
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.OLLAMA]).toBeUndefined();
    expect(OPENROUTER_PROVIDER_MAP[ProviderName.LMSTUDIO]).toBeUndefined();
  });
});

describe('toOpenRouterId', () => {
  it('builds openrouter id from provider and model name', () => {
    expect(toOpenRouterId(ProviderName.OPENAI, 'gpt-4o')).toBe('openai/gpt-4o');
  });

  it('returns null for unmapped providers', () => {
    expect(toOpenRouterId(ProviderName.OLLAMA, 'llama3')).toBeNull();
  });

  it('uses mapped prefix for mistral', () => {
    expect(toOpenRouterId(ProviderName.MISTRAL, 'mistral-large-latest')).toBe('mistralai/mistral-large-latest');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test test/lilka/unit/server/modules/models/outbound/seed/configs/openrouter-provider-map.config.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

```typescript
// src/server/modules/lilka/models/outbound/seed/configs/openrouter-provider-map.config.ts
import { ProviderName } from '@/server/shared/common/enums/provider-name.enum';

export const OPENROUTER_PROVIDER_MAP: Partial<Record<ProviderName, string>> = {
  [ProviderName.OPENAI]: 'openai',
  [ProviderName.ANTHROPIC]: 'anthropic',
  [ProviderName.GOOGLE]: 'google',
  [ProviderName.MISTRAL]: 'mistralai',
  [ProviderName.COHERE]: 'cohere',
  [ProviderName.TOGETHER]: 'together',
  [ProviderName.GROQ]: 'groq',
  [ProviderName.REPLICATE]: 'replicate',
  [ProviderName.HUGGINGFACE]: 'huggingface',
  [ProviderName.GROK]: 'x-ai',
  [ProviderName.OPENCODE]: 'opencode',
  [ProviderName.OPENROUTER]: 'openrouter',
};

export function toOpenRouterId(providerName: string, modelName: string): string | null {
  const prefix = OPENROUTER_PROVIDER_MAP[providerName as ProviderName];
  if (!prefix) return null;
  return `${prefix}/${modelName}`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test test/lilka/unit/server/modules/models/outbound/seed/configs/openrouter-provider-map.config.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/server/modules/lilka/models/outbound/seed/configs/openrouter-provider-map.config.ts test/lilka/unit/server/modules/models/outbound/seed/configs/openrouter-provider-map.config.test.ts
git commit -m "feat(models): add OpenRouter provider name mapping config"
```

---

### Task 4: ModelService — updateCapabilities method

**Files:**
- Modify: `src/server/modules/lilka/models/domain/services/model.service.ts`
- Test: `test/lilka/unit/server/modules/models/domain/services/model.service.test.ts`

- [ ] **Step 1: Write the test**

Append to existing test file:

```typescript
// test/lilka/unit/server/modules/models/domain/services/model.service.test.ts
// Add to existing describe block:

it('updates capabilities for a model', async () => {
  let capturedUpdate: any;
  let capturedId: any;

  const service = new ModelService({
    find: async () => [],
    findOne: async () => null,
    create: (data: any) => data,
    save: async (data: any) => data,
    update: async (id: any, data: any) => {
      capturedId = id;
      capturedUpdate = data;
    },
    delete: async () => ({ affected: 0 }),
  } as any);

  await service.updateCapabilities('model-1', {
    openRouterId: 'openai/gpt-4o',
    inputModalities: ['text', 'image'],
    outputModalities: ['text'],
  });

  expect(capturedId).toBe('model-1');
  expect(capturedUpdate.openRouterId).toBe('openai/gpt-4o');
  expect(capturedUpdate.inputModalities).toEqual(['text', 'image']);
  expect(capturedUpdate.outputModalities).toEqual(['text']);
});

it('bulk updates capabilities for multiple models', async () => {
  const updates: any[] = [];

  const service = new ModelService({
    find: async () => [],
    findOne: async () => null,
    create: (data: any) => data,
    save: async (data: any) => data,
    update: async (id: any, data: any) => {
      updates.push({ id, ...data });
    },
    delete: async () => ({ affected: 0 }),
  } as any);

  await service.bulkUpdateCapabilities([
    { id: 'model-1', openRouterId: 'openai/gpt-4o', inputModalities: ['text', 'image'], outputModalities: ['text'] },
    { id: 'model-2', openRouterId: 'anthropic/claude-3.5-sonnet', inputModalities: ['text'], outputModalities: ['text'] },
  ]);

  expect(updates).toHaveLength(2);
  expect(updates[0].id).toBe('model-1');
  expect(updates[1].id).toBe('model-2');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test test/lilka/unit/server/modules/models/domain/services/model.service.test.ts`
Expected: FAIL — `updateCapabilities` is not a function

- [ ] **Step 3: Add methods to ModelService**

Add these methods to the `ModelService` class in `model.service.ts`:

```typescript
// Add to ModelService class:

async updateCapabilities(
  id: string,
  data: ModelCapabilityData,
): Promise<void> {
  await this.repository.update(id, {
    openRouterId: data.openRouterId,
    inputModalities: data.inputModalities,
    outputModalities: data.outputModalities,
  });
}

async bulkUpdateCapabilities(updates: ModelCapabilityUpdate[]): Promise<void> {
  for (const update of updates) {
    await this.repository.update(update.id, {
      openRouterId: update.openRouterId,
      inputModalities: update.inputModalities,
      outputModalities: update.outputModalities,
    });
  }
}
```

Add these interfaces after the existing `ModelUpdateData` interface:

```typescript
export interface ModelCapabilityData {
  openRouterId: string;
  inputModalities: string[];
  outputModalities: string[];
}

export interface ModelCapabilityUpdate extends ModelCapabilityData {
  id: string;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test test/lilka/unit/server/modules/models/domain/services/model.service.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/server/modules/lilka/models/domain/services/model.service.ts test/lilka/unit/server/modules/models/domain/services/model.service.test.ts
git commit -m "feat(models): add updateCapabilities and bulkUpdateCapabilities to ModelService"
```

---

### Task 5: ModelCapabilitySeed

**Files:**
- Create: `src/server/modules/lilka/models/outbound/seed/model-capability.seed.ts`
- Test: `test/lilka/unit/server/modules/models/outbound/seed/model-capability.seed.test.ts`

- [ ] **Step 1: Write the test**

```typescript
// test/lilka/unit/server/modules/models/outbound/seed/model-capability.seed.test.ts
import { describe, expect, it } from 'bun:test';
import { ModelCapabilitySeed } from '@/server/modules/lilka/models/outbound/seed/model-capability.seed';

function createMockHttpPort(responseBody: unknown) {
  return {
    get: async () => ({ statusCode: 200, body: responseBody }),
  };
}

function createMockModelService(models: any[]) {
  const updates: any[] = [];
  return {
    queryModels: async () => models,
    bulkUpdateCapabilities: async (data: any[]) => {
      updates.push(...data);
    },
    _updates: updates,
  };
}

function createMockLogger() {
  return { info: () => {}, warn: () => {}, error: () => {} };
}

describe('ModelCapabilitySeed', () => {
  it('matches local models to OpenRouter by provider/name and updates capabilities', async () => {
    const openRouterResponse = {
      data: [
        {
          id: 'openai/gpt-4o',
          architecture: {
            input_modalities: ['text', 'image'],
            output_modalities: ['text'],
          },
        },
        {
          id: 'anthropic/claude-3.5-sonnet',
          architecture: {
            input_modalities: ['text', 'image'],
            output_modalities: ['text'],
          },
        },
      ],
    };

    const localModels = [
      { id: 'uuid-1', name: 'gpt-4o', provider: { name: 'openai' } },
      { id: 'uuid-2', name: 'claude-3.5-sonnet', provider: { name: 'anthropic' } },
      { id: 'uuid-3', name: 'my-local-model', provider: { name: 'ollama' } },
    ];

    const mockModelService = createMockModelService(localModels);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      createMockHttpPort(openRouterResponse) as any,
      mockModelService as any,
    );

    await seed.syncCapabilities();

    expect(mockModelService._updates).toHaveLength(2);
    expect(mockModelService._updates[0]).toEqual({
      id: 'uuid-1',
      openRouterId: 'openai/gpt-4o',
      inputModalities: ['text', 'image'],
      outputModalities: ['text'],
    });
    expect(mockModelService._updates[1]).toEqual({
      id: 'uuid-2',
      openRouterId: 'anthropic/claude-3.5-sonnet',
      inputModalities: ['text', 'image'],
      outputModalities: ['text'],
    });
  });

  it('skips models without matching OpenRouter entry', async () => {
    const openRouterResponse = { data: [] };
    const localModels = [
      { id: 'uuid-1', name: 'gpt-4o', provider: { name: 'openai' } },
    ];

    const mockModelService = createMockModelService(localModels);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      createMockHttpPort(openRouterResponse) as any,
      mockModelService as any,
    );

    await seed.syncCapabilities();

    expect(mockModelService._updates).toHaveLength(0);
  });

  it('handles OpenRouter API failure gracefully', async () => {
    const mockHttpPort = {
      get: async () => ({ statusCode: 500, body: null }),
    };
    const mockModelService = createMockModelService([]);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      mockHttpPort as any,
      mockModelService as any,
    );

    await seed.syncCapabilities();

    expect(mockModelService._updates).toHaveLength(0);
  });

  it('uses fuzzy match when exact provider/name does not match', async () => {
    const openRouterResponse = {
      data: [
        {
          id: 'mistralai/mistral-large-latest',
          architecture: {
            input_modalities: ['text'],
            output_modalities: ['text'],
          },
        },
      ],
    };

    const localModels = [
      { id: 'uuid-1', name: 'mistral-large-latest', provider: { name: 'mistral' } },
    ];

    const mockModelService = createMockModelService(localModels);
    const seed = new ModelCapabilitySeed(
      createMockLogger() as any,
      createMockHttpPort(openRouterResponse) as any,
      mockModelService as any,
    );

    await seed.syncCapabilities();

    expect(mockModelService._updates).toHaveLength(1);
    expect(mockModelService._updates[0].openRouterId).toBe('mistralai/mistral-large-latest');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test test/lilka/unit/server/modules/models/outbound/seed/model-capability.seed.test.ts`
Expected: FAIL — module not found

- [ ] **Step 3: Write the implementation**

```typescript
// src/server/modules/lilka/models/outbound/seed/model-capability.seed.ts
import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { HttpPort } from '@/server/shared/common/helpers/ports/http.port';
import { type ModelCapabilityUpdate, ModelService } from '../../domain/services/model.service';
import {
  OPENROUTER_PROVIDER_MAP,
  toOpenRouterId,
} from './configs/openrouter-provider-map.config';

const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';

interface OpenRouterModel {
  id: string;
  architecture?: {
    input_modalities?: string[];
    output_modalities?: string[];
  };
}

interface OpenRouterResponse {
  data: OpenRouterModel[];
}

@Injectable()
export class ModelCapabilitySeed {
  constructor(
    private readonly logger: PinoLogger,
    private readonly httpPort: HttpPort,
    private readonly modelService: ModelService,
  ) {}

  async syncCapabilities(): Promise<void> {
    try {
      this.logger.info('Fetching model capabilities from OpenRouter...');

      const openRouterModels = await this.fetchOpenRouterModels();
      if (!openRouterModels) return;

      const openRouterLookup = this.buildLookup(openRouterModels);
      const localModels = await this.modelService.queryModels();

      const updates: ModelCapabilityUpdate[] = [];

      for (const local of localModels) {
        const providerName = local.provider?.name;
        if (!providerName) continue;

        const match = this.findMatch(providerName, local.name, openRouterLookup);
        if (!match) continue;

        updates.push({
          id: local.id,
          openRouterId: match.id,
          inputModalities: match.architecture?.input_modalities ?? [],
          outputModalities: match.architecture?.output_modalities ?? [],
        });
      }

      if (updates.length > 0) {
        await this.modelService.bulkUpdateCapabilities(updates);
      }

      this.logger.info(`Synced capabilities for ${updates.length} models from OpenRouter.`);
    } catch (error) {
      this.logger.error({ error }, 'Failed to sync model capabilities from OpenRouter.');
    }
  }

  private async fetchOpenRouterModels(): Promise<OpenRouterModel[] | null> {
    const response = await this.httpPort.get<OpenRouterResponse>({
      url: OPENROUTER_MODELS_URL,
      timeout: 15000,
    });

    if (response.statusCode !== 200) {
      this.logger.warn(`OpenRouter API returned status ${response.statusCode}`);
      return null;
    }

    return response.body?.data ?? null;
  }

  private buildLookup(models: OpenRouterModel[]): Map<string, OpenRouterModel> {
    const lookup = new Map<string, OpenRouterModel>();
    for (const model of models) {
      lookup.set(model.id, model);
    }
    return lookup;
  }

  private findMatch(
    providerName: string,
    modelName: string,
    lookup: Map<string, OpenRouterModel>,
  ): OpenRouterModel | null {
    const exactId = toOpenRouterId(providerName, modelName);
    if (exactId && lookup.has(exactId)) {
      return lookup.get(exactId)!;
    }

    for (const [id, model] of lookup) {
      const suffix = id.split('/').slice(1).join('/');
      if (suffix === modelName) {
        return model;
      }
    }

    return null;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test test/lilka/unit/server/modules/models/outbound/seed/model-capability.seed.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/server/modules/lilka/models/outbound/seed/model-capability.seed.ts test/lilka/unit/server/modules/models/outbound/seed/model-capability.seed.test.ts
git commit -m "feat(models): add ModelCapabilitySeed for OpenRouter sync"
```

---

### Task 6: Wire ModelCapabilitySeed into Startup

**Files:**
- Modify: `src/server/modules/lilka/models/models.module.ts`
- Modify: `src/server/modules/lilka/providers/outbound/seed/provider.seed.ts`

- [ ] **Step 1: Register in module**

```typescript
// src/server/modules/lilka/models/models.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ModelEntity } from './domain/entities/model.entity';
import { ModelService } from './domain/services/model.service';
import { ModelRouter } from './inbound/routers/model.router';
import { ModelsSeed } from './outbound/seed/models.seed';
import { ModelCapabilitySeed } from './outbound/seed/model-capability.seed';

@Module({
  imports: [TypeOrmModule.forFeature([ModelEntity])],
  providers: [ModelRouter, ModelService, ModelsSeed, ModelCapabilitySeed],
  exports: [ModelService, ModelsSeed, ModelCapabilitySeed],
})
export class ModelsModule {}
```

- [ ] **Step 2: Call sync after model seeding in ProvidersSeed**

```typescript
// src/server/modules/lilka/providers/outbound/seed/provider.seed.ts
import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { isUnauthenticatedProvider } from '@/server/shared/common/utils/provider-classifier';
import { ModelsSeed } from '@/server/modules/lilka/models/outbound/seed/models.seed';
import { ModelCapabilitySeed } from '@/server/modules/lilka/models/outbound/seed/model-capability.seed';
import { ProviderService } from '../../domain/services/provider.service';
import { ALL_PROVIDER_CONFIGS } from './configs/providers.config';

@Injectable()
export class ProvidersSeed implements OnApplicationBootstrap {
  constructor(
    private readonly logger: PinoLogger,
    private readonly providersService: ProviderService,
    private readonly modelsSeed: ModelsSeed,
    private readonly modelCapabilitySeed: ModelCapabilitySeed,
  ) {}

  onApplicationBootstrap() {
    this.seed();
  }

  async seed(): Promise<void> {
    const existingProviders = await this.providersService.queryProviders();

    for (const config of ALL_PROVIDER_CONFIGS) {
      this.logger.info(`Seeding ${config.name} provider`);
      const existingProvider = existingProviders.find((p) => p.name === config.name);

      let providerId: string;
      if (existingProvider) {
        this.logger.info(`Provider '${config.name}' already exists, skipping creation.`);
        providerId = existingProvider.id;
      } else {
        const provider = await this.providersService.createProvider({
          name: config.name,
          baseUrl: config.baseUrl,
        });
        this.logger.info(`Created provider '${provider.name}' with ID: ${provider.id}`);
        providerId = provider.id;
      }

      if (isUnauthenticatedProvider(config.name)) {
        await this.modelsSeed.seedModels(providerId, config);
      }
    }

    await this.modelCapabilitySeed.syncCapabilities();
  }
}
```

- [ ] **Step 3: Run existing tests to verify no regressions**

Run: `bun test test/lilka/unit/server/modules/models/ test/lilka/unit/server/modules/providers/`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add src/server/modules/lilka/models/models.module.ts src/server/modules/lilka/providers/outbound/seed/provider.seed.ts
git commit -m "feat(models): wire ModelCapabilitySeed into startup sequence"
```

---

### Task 7: DTO and Mapper — Expose Modalities

**Files:**
- Modify: `src/server/modules/lilka/models/inbound/dtos/model.dtos.ts`
- Modify: `src/server/modules/lilka/models/domain/mappers/model.mapper.ts`
- Test: `test/lilka/unit/server/modules/models/inbound/dtos/model.dtos.test.ts`

- [ ] **Step 1: Update the DTO schema**

Add to `ModelSchema` in `model.dtos.ts`, after the `provider` field:

```typescript
inputModalities: z.array(z.string()).nullable().optional(),
outputModalities: z.array(z.string()).nullable().optional(),
```

- [ ] **Step 2: Update the mapper**

Replace `model.mapper.ts` contents:

```typescript
// src/server/modules/lilka/models/domain/mappers/model.mapper.ts
import type { ModelEntity } from '../entities/model.entity';

export function toModelDto(entity: ModelEntity) {
  return {
    id: entity.id,
    name: entity.name,
    supportsTools: entity.supportsTools,
    supportsStreaming: entity.supportsStreaming,
    contextWindow: entity.contextWindow ?? null,
    provider: entity.provider
      ? { id: entity.provider.id, name: entity.provider.name }
      : null,
    inputModalities: entity.inputModalities ?? null,
    outputModalities: entity.outputModalities ?? null,
  };
}

export function toModelDtoList(entities: ModelEntity[]) {
  return entities.map(toModelDto);
}
```

- [ ] **Step 3: Run DTO tests**

Run: `bun test test/lilka/unit/server/modules/models/inbound/dtos/model.dtos.test.ts`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add src/server/modules/lilka/models/inbound/dtos/model.dtos.ts src/server/modules/lilka/models/domain/mappers/model.mapper.ts
git commit -m "feat(models): expose inputModalities and outputModalities in DTO"
```

---

### Task 8: Frontend — ModelOption with Modalities

**Files:**
- Modify: `src/client/lilka/hooks/useModels.ts`
- Modify: `src/client/lilka/hooks/model-option.ts`

- [ ] **Step 1: Update ModelOption interface**

```typescript
// src/client/lilka/hooks/useModels.ts
import { useMemo } from 'react';
import type { ModelDto } from '@/server/modules/lilka/models/inbound/dtos/model.dtos';
import { trpc } from '../service';
import { toModelOption } from './model-option';

export interface ModelOption {
  id: string;
  name: string;
  providerName: string;
  inputModalities: string[];
  outputModalities: string[];
}

export function useModels() {
  const { data: rawModels, isLoading } = trpc.modelRouter.queryModels.useQuery();

  const models: ModelOption[] = useMemo(() => {
    if (!rawModels) return [];
    return (rawModels as ModelDto[]).map(toModelOption);
  }, [rawModels]);

  return { models, isLoading };
}
```

- [ ] **Step 2: Update toModelOption mapper**

```typescript
// src/client/lilka/hooks/model-option.ts
import type { ModelDto } from '@/server/modules/lilka/models/inbound/dtos/model.dtos';
import type { ModelOption } from './useModels';

interface ModelWithProvider extends Pick<ModelDto, 'provider' | 'inputModalities' | 'outputModalities'> {
  id: string;
  name: string;
}

export function toModelOption(model: ModelWithProvider): ModelOption {
  return {
    id: model.id,
    name: model.name,
    providerName: model.provider?.name ?? 'unknown',
    inputModalities: model.inputModalities ?? [],
    outputModalities: model.outputModalities ?? [],
  };
}
```

- [ ] **Step 3: Commit**

```bash
git add src/client/lilka/hooks/useModels.ts src/client/lilka/hooks/model-option.ts
git commit -m "feat(models): add modalities to ModelOption frontend interface"
```

---

### Task 9: Frontend — useModelFilters Hook

**Files:**
- Create: `src/client/lilka/hooks/useModelFilters.ts`

- [ ] **Step 1: Write the hook**

```typescript
// src/client/lilka/hooks/useModelFilters.ts
import { useCallback, useMemo, useState } from 'react';
import type { ModelOption } from './useModels';

export function useModelFilters(models: ModelOption[]) {
  const [selectedInputs, setSelectedInputs] = useState<Set<string>>(new Set());
  const [selectedOutputs, setSelectedOutputs] = useState<Set<string>>(new Set());

  const availableInputs = useMemo(() => {
    const set = new Set<string>();
    for (const m of models) {
      for (const mod of m.inputModalities) set.add(mod);
    }
    return [...set].sort();
  }, [models]);

  const availableOutputs = useMemo(() => {
    const set = new Set<string>();
    for (const m of models) {
      for (const mod of m.outputModalities) set.add(mod);
    }
    return [...set].sort();
  }, [models]);

  const filtered = useMemo(() => {
    const hasInputFilter = selectedInputs.size > 0;
    const hasOutputFilter = selectedOutputs.size > 0;
    if (!hasInputFilter && !hasOutputFilter) return models;

    return models.filter((m) => {
      const hasModalities = m.inputModalities.length > 0 || m.outputModalities.length > 0;
      if (!hasModalities) return false;

      if (hasInputFilter) {
        for (const required of selectedInputs) {
          if (!m.inputModalities.includes(required)) return false;
        }
      }

      if (hasOutputFilter) {
        for (const required of selectedOutputs) {
          if (!m.outputModalities.includes(required)) return false;
        }
      }

      return true;
    });
  }, [models, selectedInputs, selectedOutputs]);

  const toggleInput = useCallback((modality: string) => {
    setSelectedInputs((prev) => {
      const next = new Set(prev);
      if (next.has(modality)) next.delete(modality);
      else next.add(modality);
      return next;
    });
  }, []);

  const toggleOutput = useCallback((modality: string) => {
    setSelectedOutputs((prev) => {
      const next = new Set(prev);
      if (next.has(modality)) next.delete(modality);
      else next.add(modality);
      return next;
    });
  }, []);

  return {
    filtered,
    availableInputs,
    availableOutputs,
    selectedInputs,
    selectedOutputs,
    toggleInput,
    toggleOutput,
  };
}
```

- [ ] **Step 2: Commit**

```bash
git add src/client/lilka/hooks/useModelFilters.ts
git commit -m "feat(models): add useModelFilters hook for modality chip filtering"
```

---

### Task 10: Frontend — ModelPicker Chip Filter UI

**Files:**
- Modify: `src/client/lilka/components/molecules/ModelPicker/ModelPicker.tsx`
- Modify: `src/client/lilka/components/molecules/ModelPicker/ModelPicker.css`

- [ ] **Step 1: Add chip styles to CSS**

Append to `ModelPicker.css`:

```css
/* Modality filter chips */
.model-picker__filters {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-1);
  padding: var(--spacing-2) var(--spacing-3);
  border-bottom: 1px solid var(--outline-variant);
}

.model-picker__filter-row {
  display: flex;
  align-items: center;
  gap: var(--spacing-1);
}

.model-picker__filter-label {
  font-size: 10px;
  font-weight: 700;
  color: var(--on-surface-variant);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  min-width: 48px;
}

.model-picker__chip {
  font-size: 11px;
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 9999px;
  border: 1px solid var(--outline-variant);
  background: transparent;
  color: var(--on-surface-variant);
  cursor: pointer;
  font-family: var(--font-family-base);
  transition: all 0.12s ease;
  text-transform: capitalize;
}

.model-picker__chip:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.model-picker__chip.active {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--on-accent);
}

.model-picker__chip:disabled {
  opacity: 0.3;
  cursor: not-allowed;
}
```

- [ ] **Step 2: Update ModelPicker component**

Replace `ModelPicker.tsx` with:

```tsx
// src/client/lilka/components/molecules/ModelPicker/ModelPicker.tsx
import type React from 'react';
import { useMemo, useRef, useState } from 'react';
import { PROVIDER_COLORS } from '../../../constants/provider-colors';
import { useModelFilters } from '../../../hooks/useModelFilters';
import { groupModelsByProvider } from '../../../utils/model-grouping';
import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';
import './ModelPicker.css';

interface Model {
  id: string;
  name: string;
  providerName: string;
  inputModalities: string[];
  outputModalities: string[];
}

interface ModelPickerProps {
  models: Model[];
  value: string;
  onChange: (modelId: string) => void;
  placeholder?: string;
  disabled?: boolean;
}

export const ModelPicker: React.FC<ModelPickerProps> = ({
  models,
  value,
  onChange,
  placeholder = 'Selecione um modelo...',
  disabled,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const {
    filtered: modalityFiltered,
    availableInputs,
    availableOutputs,
    selectedInputs,
    selectedOutputs,
    toggleInput,
    toggleOutput,
  } = useModelFilters(models);

  const selectedModel = models.find((m) => m.id === value);

  const filtered = useMemo(() => {
    if (!search) return modalityFiltered;
    const q = search.toLowerCase();
    return modalityFiltered.filter(
      (m) => m.name.toLowerCase().includes(q) || m.providerName.toLowerCase().includes(q),
    );
  }, [modalityFiltered, search]);

  const grouped = useMemo(() => groupModelsByProvider(filtered), [filtered]);

  const hasFilters = availableInputs.length > 0 || availableOutputs.length > 0;

  const handleOpen = () => {
    if (disabled) return;
    setIsOpen(true);
    setSearch('');
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleSelect = (modelId: string) => {
    onChange(modelId);
    setIsOpen(false);
    setSearch('');
  };

  const handleBlur = (e: React.FocusEvent) => {
    if (containerRef.current?.contains(e.relatedTarget as Node)) return;
    setIsOpen(false);
    setSearch('');
  };

  return (
    <div className="model-picker" ref={containerRef} onBlur={handleBlur}>
      <button
        type="button"
        className={`model-picker__trigger ${isOpen ? 'open' : ''} ${disabled ? 'disabled' : ''}`}
        onClick={handleOpen}
      >
        {selectedModel ? (
          <div className="model-picker__selected">
            <span className="model-picker__model-name">{selectedModel.name}</span>
            <span
              className="model-picker__provider-tag"
              style={{
                borderColor: `${PROVIDER_COLORS[selectedModel.providerName] || '#666'}44`,
                color: PROVIDER_COLORS[selectedModel.providerName] || '#999',
              }}
            >
              {selectedModel.providerName}
            </span>
          </div>
        ) : (
          <span className="model-picker__placeholder">{placeholder}</span>
        )}
        <Icon
          name="chevron-right"
          size={14}
          className={`model-picker__arrow ${isOpen ? 'rotated' : ''}`}
        />
      </button>

      {isOpen && (
        <div className="model-picker__dropdown">
          {hasFilters && (
            <div className="model-picker__filters">
              {availableInputs.length > 0 && (
                <div className="model-picker__filter-row">
                  <span className="model-picker__filter-label">Input</span>
                  {availableInputs.map((mod) => (
                    <button
                      key={`in-${mod}`}
                      type="button"
                      className={`model-picker__chip ${selectedInputs.has(mod) ? 'active' : ''}`}
                      onClick={() => toggleInput(mod)}
                    >
                      {mod}
                    </button>
                  ))}
                </div>
              )}
              {availableOutputs.length > 0 && (
                <div className="model-picker__filter-row">
                  <span className="model-picker__filter-label">Output</span>
                  {availableOutputs.map((mod) => (
                    <button
                      key={`out-${mod}`}
                      type="button"
                      className={`model-picker__chip ${selectedOutputs.has(mod) ? 'active' : ''}`}
                      onClick={() => toggleOutput(mod)}
                    >
                      {mod}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="model-picker__search">
            <Icon name="search" size={14} />
            <input
              ref={inputRef}
              className="model-picker__search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar modelo ou provedor..."
            />
          </div>
          <div className="model-picker__list">
            {grouped.length === 0 ? (
              <div className="model-picker__empty">
                <Typography variant="body" color="surface-variant">
                  Nenhum modelo encontrado
                </Typography>
              </div>
            ) : (
              grouped.map(([providerName, provModels]) => (
                <div key={providerName} className="model-picker__group">
                  <div
                    className="model-picker__group-header"
                    style={{
                      borderLeftColor: PROVIDER_COLORS[providerName] || '#666',
                    }}
                  >
                    {providerName.toUpperCase()}
                  </div>
                  {provModels.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`model-picker__option ${m.id === value ? 'selected' : ''}`}
                      onClick={() => handleSelect(m.id)}
                    >
                      <span className="model-picker__option-name">{m.name}</span>
                      <span
                        className="model-picker__option-provider"
                        style={{ color: PROVIDER_COLORS[providerName] || '#999' }}
                      >
                        {providerName}
                      </span>
                    </button>
                  ))}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
```

- [ ] **Step 3: Run the app and verify visually**

Run: `bun run dev`
Expected: ModelPicker dropdown shows Input/Output chip rows above the search bar. Clicking a chip filters the model list.

- [ ] **Step 4: Commit**

```bash
git add src/client/lilka/components/molecules/ModelPicker/ModelPicker.tsx src/client/lilka/components/molecules/ModelPicker/ModelPicker.css
git commit -m "feat(models): add modality filter chips to ModelPicker UI"
```

---

### Task 11: Run Full Test Suite and Verify

- [ ] **Step 1: Run all model-related tests**

Run: `bun test test/lilka/unit/server/modules/models/`
Expected: All tests PASS

- [ ] **Step 2: Run all provider-related tests**

Run: `bun test test/lilka/unit/server/modules/providers/`
Expected: All tests PASS

- [ ] **Step 3: Run full test suite**

Run: `bun test`
Expected: No regressions

- [ ] **Step 4: Final commit if any fixes were needed**

```bash
git add -A
git commit -m "fix(models): address test feedback from model capabilities integration"
```
