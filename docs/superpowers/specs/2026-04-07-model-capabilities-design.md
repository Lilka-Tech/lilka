# Model Capabilities — Input/Output Modality Filtering

## Summary

Add input/output modality metadata to models in Lilka, sourced from the OpenRouter API, enabling users to filter models by capability (text, image, audio, video) via clickable chips in the ModelPicker component.

## Motivation

Users need to quickly identify which models support specific input/output types (e.g., "show me models that accept images as input"). Currently, models are listed without capability metadata, forcing users to rely on external knowledge. HuggingFace and LM Studio solve this with modality categorization — Lilka should too.

## Data Source

**OpenRouter API** (`GET https://openrouter.ai/api/v1/models`) as single source of truth.

- No API key required
- Returns `input_modalities[]` and `output_modalities[]` per model
- Covers all major commercial providers (OpenAI, Anthropic, Google, Mistral, Groq, Together, etc.)
- IDs follow `{provider}/{model}` format (e.g., `openai/gpt-4o`)

### Response shape (relevant fields)

```json
{
  "data": [{
    "id": "openai/gpt-4o",
    "architecture": {
      "modality": "text+image->text",
      "input_modalities": ["text", "image"],
      "output_modalities": ["text"]
    }
  }]
}
```

## Architecture

### Approach: Cache local with sync on startup

On server startup, after existing provider/model seeding completes, a new `ModelCapabilitySeed` service fetches all models from OpenRouter, matches them to local models, and persists capabilities in the database.

```
Startup
  └→ ProviderSeed (existing)
       └→ ModelsSeed (existing) — discovers model names
            └→ ModelCapabilitySeed (NEW) — enriches with capabilities
                 1. GET openrouter.ai/api/v1/models
                 2. Build lookup: openRouterId → capabilities
                 3. Load all local models with provider
                 4. Match and update each model
```

### Matching strategy

```
openRouterId = "{providerName}/{modelName}"
```

Provider name mapping where Lilka differs from OpenRouter naming handled via a static config map (e.g., if Lilka uses `google` but OpenRouter uses `google`, no mapping needed; if a provider uses a different slug, add one entry). When exact match fails, a fuzzy fallback tries matching by model name alone across all OpenRouter entries. Models without any match (Ollama, LM Studio local models) keep `null` capabilities.

## Data Model

### New columns on `ModelEntity`

```typescript
@Column({ type: 'simple-json', nullable: true })
inputModalities?: string[];   // e.g., ["text", "image", "video"]

@Column({ type: 'simple-json', nullable: true })
outputModalities?: string[];  // e.g., ["text", "image"]

@Column({ nullable: true })
openRouterId?: string;        // e.g., "openai/gpt-4o"
```

### New enum: `Modality`

```typescript
export enum Modality {
  TEXT = 'text',
  IMAGE = 'image',
  AUDIO = 'audio',
  VIDEO = 'video',
}
```

Replaces the existing `ModelType` enum which has the same values but is not used consistently.

## Backend Changes

### New service: `ModelCapabilitySeed`

Location: `src/server/modules/lilka/models/outbound/seed/model-capability.seed.ts`

Follows the same pattern as `ModelsSeed`:

```typescript
@Injectable()
export class ModelCapabilitySeed {
  constructor(
    private readonly httpPort: HttpPort,
    private readonly modelService: ModelService,
  ) {}

  async syncCapabilities(): Promise<void> {
    // 1. Fetch OpenRouter models
    // 2. Build lookup map: openRouterId → { inputModalities, outputModalities }
    // 3. Load all local models with provider
    // 4. For each local model, match by "{provider}/{name}" and update
  }
}
```

### DTO changes

`ModelSchema` gains two new fields:

```typescript
inputModalities: z.array(z.string()).nullable().optional(),
outputModalities: z.array(z.string()).nullable().optional(),
```

### Mapper changes

`toModelDto` includes new fields:

```typescript
inputModalities: entity.inputModalities ?? null,
outputModalities: entity.outputModalities ?? null,
```

### Module registration

`ModelsModule` registers `ModelCapabilitySeed` as a provider and export.

## Frontend Changes

### `ModelOption` interface

```typescript
export interface ModelOption {
  id: string;
  name: string;
  providerName: string;
  inputModalities: string[];   // new
  outputModalities: string[];  // new
}
```

### New hook: `useModelFilters`

```typescript
export function useModelFilters(models: ModelOption[]) {
  const [selectedInputs, setSelectedInputs] = useState<Set<string>>(new Set());
  const [selectedOutputs, setSelectedOutputs] = useState<Set<string>>(new Set());

  const availableInputs = useMemo(/* unique from models */, [models]);
  const availableOutputs = useMemo(/* unique from models */, [models]);

  const filtered = useMemo(/* AND filter */, [models, selectedInputs, selectedOutputs]);

  return { filtered, availableInputs, availableOutputs, selectedInputs, selectedOutputs, toggleInput, toggleOutput };
}
```

Filtering is AND-based: selecting `image` + `text` as inputs shows models that accept **both**.

### `ModelPicker` changes

Above the search bar, two rows of toggle chips:

```
┌──────────────────────────────────────┐
│ Input:  [Text] [Image] [Audio] [Video] │
│ Output: [Text] [Image] [Audio] [Video] │
├──────────────────────────────────────┤
│ 🔍 Buscar modelo ou provedor...       │
├──────────────────────────────────────┤
│ OPENAI                                │
│   gpt-4o                              │
│ ANTHROPIC                             │
│   claude-3.5-sonnet                   │
└──────────────────────────────────────┘
```

- Chips toggle active/inactive with visual distinction
- Chips disabled if no available model has that modality
- Filtering happens client-side (model list is small enough)
- Models with `null` capabilities visible when no filter active, hidden when any filter applied

## Files Affected

| Layer | File | Change |
|-------|------|--------|
| Entity | `model.entity.ts` | +3 columns |
| Enum | `modality.enum.ts` | New file (replaces `ModelType`) |
| Seed | `model-capability.seed.ts` | New service |
| Module | `models.module.ts` | Register new seed |
| Mapper | `model.mapper.ts` | +2 fields |
| DTO | `model.dtos.ts` | +2 fields in schema |
| Hook | `useModels.ts` + `model-option.ts` | +modalities in ModelOption |
| Hook | `useModelFilters.ts` | New hook |
| Component | `ModelPicker.tsx` + `.css` | +filter chips UI |

## Out of Scope

- Local models (Ollama, LM Studio) — no capabilities, appear normally without filter
- Manual re-sync by user (can be added later)
- Cron job for periodic updates — startup sync only for now
- Server-side filtering query (backend exposes it as convenience, picker uses client-side)
