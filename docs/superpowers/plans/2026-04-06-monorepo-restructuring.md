# Monorepo Restructuring Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restructure the Lilka repo from a flat monolith into a Bun workspaces monorepo with `apps/lilka`, `apps/marketplace` (skeleton), and `packages/shared`.

**Architecture:** Move existing code into `apps/lilka/` with zero internal changes. Extract `LilkaPackageSchema` + related Zod schemas into `packages/shared` (`@lilka/shared`). Create a minimal NestJS skeleton in `apps/marketplace/`. Root `package.json` uses Bun workspaces.

**Tech Stack:** Bun workspaces, TypeScript, NestJS, Vite, Zod, Biome

---

### Task 1: Move `src/` and `test/` into `apps/lilka/`

**Files:**
- Move: `src/` → `apps/lilka/src/`
- Move: `test/` → `apps/lilka/test/`

- [ ] **Step 1: Create the directory structure**

```bash
mkdir -p apps/lilka
```

- [ ] **Step 2: Move `src/` and `test/` with git**

```bash
git mv src apps/lilka/src
git mv test apps/lilka/test
```

- [ ] **Step 3: Commit the move**

```bash
git add -A
git commit -m "refactor: move src/ and test/ into apps/lilka/"
```

---

### Task 2: Create `apps/lilka/package.json`

**Files:**
- Create: `apps/lilka/package.json`
- Modify: `package.json` (root — replace with workspace config)

- [ ] **Step 1: Create `apps/lilka/package.json`**

Copy all `dependencies`, `devDependencies`, and `scripts` from the current root `package.json` into `apps/lilka/package.json`. Adjust scripts for the new relative paths:

```json
{
  "name": "lilka-coworker",
  "version": "1.0.0",
  "description": "OmniFinder Workspace Engine",
  "scripts": {
    "start:server": "bun run src/server/main.ts",
    "start:server:dev": "bun run --watch src/server/main.ts",
    "start:client:dev": "vite --config src/client/vite.config.ts",
    "build:client:dev": "vite build --config src/client/vite.config.ts",
    "start:dev": "concurrently \"bun run start:server:dev\" \"bun run start:client:dev\"",
    "trpc:generate": "nestjs-trpc generate --entrypoint src/server/app.module.ts --output src/client/service",
    "lint": "biome check .",
    "lint:fix": "biome check --write .",
    "typecheck": "npx tsc --noEmit",
    "test": "bun --config=test/bunfig.toml test",
    "test:unit": "bun --config=test/bunfig.toml test test/unit",
    "test:integration": "bun --config=test/bunfig.toml test --concurrency=1 test/integration",
    "test:e2e": "bun --config=test/bunfig.toml test --concurrency=1 test/e2e"
  },
  "dependencies": {
    "@ai-sdk/anthropic": "^3.0.58",
    "@ai-sdk/cohere": "^3.0.27",
    "@ai-sdk/google": "^3.0.43",
    "@ai-sdk/groq": "^3.0.31",
    "@ai-sdk/huggingface": "^1.0.39",
    "@ai-sdk/mistral": "^3.0.27",
    "@ai-sdk/openai": "^3.0.41",
    "@ai-sdk/provider": "^3.0.8",
    "@ai-sdk/replicate": "^2.0.26",
    "@ai-sdk/togetherai": "^2.0.41",
    "@auth0/auth0-spa-js": "^2.18.3",
    "@dnd-kit/core": "^6.3.1",
    "@dnd-kit/sortable": "^10.0.0",
    "@dnd-kit/utilities": "^3.2.2",
    "@fastify/static": "^9.0.0",
    "@lilka/shared": "workspace:*",
    "@modelcontextprotocol/sdk": "^1.27.1",
    "@nestjs/common": "^11.1.17",
    "@nestjs/core": "^11.1.17",
    "@nestjs/event-emitter": "^3.0.1",
    "@nestjs/platform-fastify": "^11.1.17",
    "@nestjs/typeorm": "^11.0.0",
    "@openrouter/ai-sdk-provider": "^2.3.3",
    "@tanstack/react-query": "^5.94.5",
    "@trpc/client": "^11.14.1",
    "@trpc/react-query": "^11.14.1",
    "@trpc/server": "^11.13.4",
    "@types/react-syntax-highlighter": "^15.5.13",
    "ai": "^6.0.116",
    "ai-sdk-provider-opencode-sdk": "^3.0.0",
    "chokidar": "^5.0.0",
    "class-transformer": "^0.5.1",
    "class-validator": "^0.15.1",
    "mathjs": "^15.1.1",
    "nestjs-pino": "^4.3.1",
    "nestjs-trpc": "^2.9.1",
    "ollama-ai-provider-v2": "^3.4.0",
    "pino-http": "^11.0.0",
    "pino-pretty": "^13.1.3",
    "react": "^19.2.4",
    "react-dom": "^19.2.4",
    "react-markdown": "^10.1.0",
    "react-syntax-highlighter": "^16.1.1",
    "reflect-metadata": "^0.2.2",
    "remark-gfm": "^4.0.1",
    "rxjs": "^7.8.1",
    "sqlite3": "^6.0.1",
    "typeorm": "^0.3.6",
    "undici": "^7.3.0",
    "zod": "^4.3.6"
  },
  "devDependencies": {
    "@biomejs/biome": "^2.4.7",
    "@nestjs/platform-express": "^11.1.17",
    "@nestjs/testing": "^11.1.17",
    "@types/bun": "^1.3.10",
    "@types/mathjs": "^9.4.1",
    "@types/node": "^25.5.0",
    "@types/react": "^19.2.14",
    "@types/react-dom": "^19.2.3",
    "@vitejs/plugin-react": "^6.0.1",
    "concurrently": "^9.2.1",
    "typescript": "^5.7.3",
    "vite": "^8.0.1"
  }
}
```

- [ ] **Step 2: Replace root `package.json` with workspace config**

```json
{
  "name": "lilka-monorepo",
  "private": true,
  "workspaces": ["apps/*", "packages/*"],
  "scripts": {
    "dev": "bun run --filter lilka-coworker start:dev",
    "dev:marketplace": "bun run --filter @lilka/marketplace dev",
    "test": "bun run --filter '*' test",
    "test:lilka": "bun run --filter lilka-coworker test",
    "lint": "biome check .",
    "lint:fix": "biome check --write ."
  },
  "devDependencies": {
    "@biomejs/biome": "^2.4.7",
    "typescript": "^5.7.3"
  }
}
```

- [ ] **Step 3: Commit**

```bash
git add package.json apps/lilka/package.json
git commit -m "refactor: split package.json into root workspace + apps/lilka"
```

---

### Task 3: Create `apps/lilka/tsconfig.json` and root `tsconfig.json`

**Files:**
- Move: `tsconfig.json` → `apps/lilka/tsconfig.json` (adjust paths)
- Create: `tsconfig.json` (root — project references)

- [ ] **Step 1: Move tsconfig to apps/lilka/ with git**

```bash
git mv tsconfig.json apps/lilka/tsconfig.json
```

- [ ] **Step 2: Verify `apps/lilka/tsconfig.json` content is correct**

The content should be (same as before — `baseUrl: "./"` is already relative):

```json
{
  "compilerOptions": {
    "module": "NodeNext",
    "declaration": true,
    "removeComments": true,
    "emitDecoratorMetadata": true,
    "experimentalDecorators": true,
    "allowSyntheticDefaultImports": true,
    "target": "ES2022",
    "sourceMap": true,
    "outDir": "./dist",
    "baseUrl": "./",
    "paths": {
      "@/*": ["src/*"]
    },
    "incremental": true,
    "skipLibCheck": true,
    "strict": true,
    "strictNullChecks": true,
    "noImplicitAny": true,
    "moduleResolution": "NodeNext",
    "jsx": "react-jsx"
  },
  "include": ["src/**/*.ts", "test/**/*.ts", "src/**/*.tsx", "test/**/*.tsx"],
  "exclude": ["node_modules", "dist"]
}
```

No changes needed — `baseUrl: "./"` and `paths: { "@/*": ["src/*"] }` work relative to the config file location.

- [ ] **Step 3: Create root `tsconfig.json` with project references**

```json
{
  "references": [
    { "path": "apps/lilka" },
    { "path": "apps/marketplace" },
    { "path": "packages/shared" }
  ],
  "files": []
}
```

- [ ] **Step 4: Commit**

```bash
git add tsconfig.json apps/lilka/tsconfig.json
git commit -m "refactor: move tsconfig to apps/lilka, add root project references"
```

---

### Task 4: Set up Biome config (root + app)

**Files:**
- Modify: `biome.json` (root — remove app-specific overrides)
- Create: `apps/lilka/biome.json` (extends root + app-specific overrides)

- [ ] **Step 1: Update root `biome.json` — remove the lilka-specific override**

Remove the `overrides` array that references `src/client/service/server.ts` (this path is now in `apps/lilka/`). The root config keeps all shared rules:

```json
{
  "$schema": "https://biomejs.dev/schemas/2.4.8/schema.json",
  "assist": {
    "actions": {
      "source": {
        "organizeImports": "on"
      }
    }
  },
  "linter": {
    "enabled": true,
    "rules": {
      "recommended": true,
      "a11y": {
        "useKeyWithClickEvents": "off",
        "noStaticElementInteractions": "off",
        "noSvgWithoutTitle": "off",
        "noAutofocus": "off",
        "useValidAriaRole": "off"
      },
      "suspicious": {
        "noExplicitAny": "off"
      },
      "style": {
        "useImportType": "off",
        "noParameterAssign": "off",
        "useNamingConvention": "off"
      }
    }
  },
  "formatter": {
    "enabled": true,
    "formatWithErrors": false,
    "indentStyle": "space",
    "indentWidth": 2,
    "lineEnding": "lf",
    "lineWidth": 100
  },
  "javascript": {
    "parser": {
      "unsafeParameterDecoratorsEnabled": true
    },
    "formatter": {
      "quoteStyle": "single",
      "trailingCommas": "all"
    }
  },
  "files": {
    "ignoreUnknown": true,
    "includes": ["**", "!dist", "!node_modules"]
  }
}
```

- [ ] **Step 2: Create `apps/lilka/biome.json`**

```json
{
  "extends": ["../../biome.json"],
  "overrides": [
    {
      "includes": ["src/client/service/server.ts"],
      "linter": {
        "enabled": false
      },
      "formatter": {
        "enabled": false
      }
    }
  ]
}
```

- [ ] **Step 3: Commit**

```bash
git add biome.json apps/lilka/biome.json
git commit -m "refactor: split biome config into root base + apps/lilka overrides"
```

---

### Task 5: Fix Vite config paths

**Files:**
- Modify: `apps/lilka/src/client/vite.config.ts`

- [ ] **Step 1: Update `vite.config.ts` alias and build output**

The `@/` alias resolution uses `path.resolve(__dirname, '../../src/')`. After the move, the config file is at `apps/lilka/src/client/vite.config.ts`, and `src/` is at `apps/lilka/src/`. The relative path `../../src/` still resolves correctly because:
- `__dirname` = `apps/lilka/src/client`
- `../../src/` = `apps/lilka/src/` ✓

The `build.outDir` is `../../dist` relative to `root` (`src/client`), which resolves to `apps/lilka/dist/`. This is correct.

**No changes needed to `vite.config.ts`.** The `root: "src/client"` is relative to where vite is invoked (the app directory), and all other paths are relative to `__dirname` or `root`. Verify by running the dev server in Task 8.

- [ ] **Step 2: Commit (skip if no changes)**

No commit needed — file is unchanged.

---

### Task 6: Create `packages/shared`

**Files:**
- Create: `packages/shared/package.json`
- Create: `packages/shared/tsconfig.json`
- Create: `packages/shared/src/index.ts`
- Create: `packages/shared/src/package-schemas.ts`

- [ ] **Step 1: Create directory structure**

```bash
mkdir -p packages/shared/src
```

- [ ] **Step 2: Create `packages/shared/package.json`**

```json
{
  "name": "@lilka/shared",
  "version": "1.0.0",
  "private": true,
  "main": "src/index.ts",
  "types": "src/index.ts",
  "dependencies": {
    "zod": "^4.3.6"
  }
}
```

- [ ] **Step 3: Create `packages/shared/tsconfig.json`**

```json
{
  "compilerOptions": {
    "module": "NodeNext",
    "declaration": true,
    "target": "ES2022",
    "sourceMap": true,
    "outDir": "./dist",
    "baseUrl": "./",
    "skipLibCheck": true,
    "strict": true,
    "strictNullChecks": true,
    "noImplicitAny": true,
    "moduleResolution": "NodeNext"
  },
  "include": ["src/**/*.ts"],
  "exclude": ["node_modules", "dist"]
}
```

- [ ] **Step 4: Create `packages/shared/src/package-schemas.ts`**

Extract all package schemas and types from `apps/lilka/src/server/modules/packages/inbound/dtos/package.dtos.ts`. This is a copy of the schema definitions — NOT the app-specific DTOs:

```typescript
import { z } from 'zod';

export const PackageSkillFileSchema = z.object({
  path: z.string().min(1),
  content: z.string(),
});

export const PackageSkillSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  groupName: z.string().nullable(),
  files: z.array(PackageSkillFileSchema),
});

export const PackageModelRefSchema = z.object({
  providerName: z.string().min(1),
  modelName: z.string().min(1),
});

export const PackageToolRefSchema = z.object({
  toolName: z.string().min(1),
  needsApproval: z.boolean(),
});

export const PackageAgentSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  systemPrompt: z.string(),
  temperature: z.number().nullable(),
  maxTokens: z.number().nullable(),
  topP: z.number().nullable(),
  presencePenalty: z.number().nullable(),
  frequencyPenalty: z.number().nullable(),
  modelRef: PackageModelRefSchema.nullable(),
  toolRefs: z.array(PackageToolRefSchema),
  skillRefs: z.array(z.string()),
});

export const PackageCommandSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  inputTemplate: z.string().nullable(),
  agentRef: z.string().min(1),
});

interface PackageStepType {
  name: string;
  description: string | null;
  order: number;
  isQualityGate: boolean;
  maxRetries: number;
  numberOfReexecutions: number | null;
  returnToStepRef: string | null;
  parentRef: string | null;
  agentRef: string | null;
  subAgency: PackageAgencyType | null;
  parallelChildren: PackageStepType[];
}

interface PackageAgencyType {
  name: string;
  description: string;
  outputFormat: 'md' | 'txt' | 'json';
  enableDirectChat: boolean;
  steps: PackageStepType[];
}

export const PackageStepSchema: z.ZodType<PackageStepType> = z.lazy(() =>
  z.object({
    name: z.string().min(1),
    description: z.string().nullable(),
    order: z.number(),
    isQualityGate: z.boolean(),
    maxRetries: z.number(),
    numberOfReexecutions: z.number().nullable(),
    returnToStepRef: z.string().nullable(),
    parentRef: z.string().nullable(),
    agentRef: z.string().nullable(),
    subAgency: PackageAgencySchema.nullable(),
    parallelChildren: z.array(PackageStepSchema),
  }),
);

export const PackageAgencySchema: z.ZodType<PackageAgencyType> = z.lazy(() =>
  z.object({
    name: z.string().min(1),
    description: z.string(),
    outputFormat: z.enum(['md', 'txt', 'json']),
    enableDirectChat: z.boolean(),
    steps: z.array(PackageStepSchema),
  }),
);

export const LilkaPackageSchema = z
  .object({
    version: z.literal('1.0'),
    type: z.enum(['agency', 'agent', 'skill']),
    exportedAt: z.string().datetime(),
    agency: PackageAgencySchema.optional(),
    agent: PackageAgentSchema.optional(),
    skill: PackageSkillSchema.optional(),
    agents: z.array(PackageAgentSchema),
    skills: z.array(PackageSkillSchema),
    commands: z.array(PackageCommandSchema),
  })
  .refine(
    (data) => {
      if (data.type === 'agency') return data.agency !== undefined;
      if (data.type === 'agent') return data.agent !== undefined;
      if (data.type === 'skill') return data.skill !== undefined;
      return false;
    },
    { message: 'Root entity must be present for the specified type' },
  );

export type PackageSkillFile = z.infer<typeof PackageSkillFileSchema>;
export type PackageSkill = z.infer<typeof PackageSkillSchema>;
export type PackageAgent = z.infer<typeof PackageAgentSchema>;
export type PackageAgency = z.infer<typeof PackageAgencySchema>;
export type PackageStep = z.infer<typeof PackageStepSchema>;
export type PackageCommand = z.infer<typeof PackageCommandSchema>;
export type PackageModelRef = z.infer<typeof PackageModelRefSchema>;
export type PackageToolRef = z.infer<typeof PackageToolRefSchema>;
export type LilkaPackage = z.infer<typeof LilkaPackageSchema>;
```

- [ ] **Step 5: Create `packages/shared/src/index.ts`**

```typescript
export {
  PackageSkillFileSchema,
  PackageSkillSchema,
  PackageModelRefSchema,
  PackageToolRefSchema,
  PackageAgentSchema,
  PackageCommandSchema,
  PackageStepSchema,
  PackageAgencySchema,
  LilkaPackageSchema,
} from './package-schemas';

export type {
  PackageSkillFile,
  PackageSkill,
  PackageAgent,
  PackageAgency,
  PackageStep,
  PackageCommand,
  PackageModelRef,
  PackageToolRef,
  LilkaPackage,
} from './package-schemas';
```

- [ ] **Step 6: Commit**

```bash
git add packages/
git commit -m "feat: create @lilka/shared package with LilkaPackage Zod schemas"
```

---

### Task 7: Rewire `package.dtos.ts` to import from `@lilka/shared`

**Files:**
- Modify: `apps/lilka/src/server/modules/packages/inbound/dtos/package.dtos.ts`

- [ ] **Step 1: Replace schema definitions with re-exports from `@lilka/shared`**

Replace the entire file content with:

```typescript
export {
  PackageSkillFileSchema,
  PackageSkillSchema,
  PackageModelRefSchema,
  PackageToolRefSchema,
  PackageAgentSchema,
  PackageCommandSchema,
  PackageStepSchema,
  PackageAgencySchema,
  LilkaPackageSchema,
} from '@lilka/shared';

export type {
  PackageSkillFile,
  PackageSkill,
  PackageAgent,
  PackageAgency,
  PackageStep,
  PackageCommand,
  PackageModelRef,
  PackageToolRef,
  LilkaPackage,
} from '@lilka/shared';

import { z } from 'zod';
import { LilkaPackageSchema } from '@lilka/shared';

export const MutationImportPackageInput = LilkaPackageSchema;
export const MutationImportPackageOutput = z.object({
  createdIds: z.record(z.string(), z.array(z.string())),
  warnings: z.array(z.string()),
});

export const MutationValidatePackageInput = LilkaPackageSchema;
export const MutationValidatePackageOutput = z.object({
  valid: z.boolean(),
  compatible: z.boolean(),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
});

export const QueryExportInput = z.string();
export const QueryExportOutput = LilkaPackageSchema;
```

This preserves all existing exports — every file importing from `package.dtos.ts` or `package.types.ts` continues to work with zero changes.

- [ ] **Step 2: Commit**

```bash
git add apps/lilka/src/server/modules/packages/inbound/dtos/package.dtos.ts
git commit -m "refactor: rewire package.dtos.ts to import schemas from @lilka/shared"
```

---

### Task 8: Create marketplace skeleton

**Files:**
- Create: `apps/marketplace/package.json`
- Create: `apps/marketplace/tsconfig.json`
- Create: `apps/marketplace/src/main.ts`
- Create: `apps/marketplace/src/app.module.ts`

- [ ] **Step 1: Create directory structure**

```bash
mkdir -p apps/marketplace/src
```

- [ ] **Step 2: Create `apps/marketplace/package.json`**

```json
{
  "name": "@lilka/marketplace",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "dev": "bun run --watch src/main.ts",
    "start": "bun run src/main.ts",
    "test": "echo 'No tests yet'"
  },
  "dependencies": {
    "@lilka/shared": "workspace:*",
    "@nestjs/common": "^11.1.17",
    "@nestjs/core": "^11.1.17",
    "@nestjs/platform-fastify": "^11.1.17",
    "reflect-metadata": "^0.2.2",
    "zod": "^4.3.6"
  }
}
```

- [ ] **Step 3: Create `apps/marketplace/tsconfig.json`**

```json
{
  "compilerOptions": {
    "module": "NodeNext",
    "declaration": true,
    "emitDecoratorMetadata": true,
    "experimentalDecorators": true,
    "allowSyntheticDefaultImports": true,
    "target": "ES2022",
    "sourceMap": true,
    "outDir": "./dist",
    "baseUrl": "./",
    "skipLibCheck": true,
    "strict": true,
    "strictNullChecks": true,
    "noImplicitAny": true,
    "moduleResolution": "NodeNext"
  },
  "include": ["src/**/*.ts"],
  "exclude": ["node_modules", "dist"]
}
```

- [ ] **Step 4: Create `apps/marketplace/src/app.module.ts`**

```typescript
import { Module } from '@nestjs/common';

@Module({
  imports: [],
})
export class AppModule {}
```

- [ ] **Step 5: Create `apps/marketplace/src/main.ts`**

```typescript
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter());

  await app.listen(process.env.PORT ?? 3001, '0.0.0.0');
  console.log(`Marketplace API running on port ${process.env.PORT ?? 3001}`);
}
bootstrap();
```

- [ ] **Step 6: Commit**

```bash
git add apps/marketplace/
git commit -m "feat: add marketplace NestJS skeleton app"
```

---

### Task 9: Install dependencies and validate

**Files:**
- No file changes — validation only

- [ ] **Step 1: Delete old `node_modules` and reinstall**

```bash
rm -rf node_modules apps/lilka/node_modules packages/shared/node_modules apps/marketplace/node_modules
bun install
```

Expected: no errors, `bun.lock` updated.

- [ ] **Step 2: Run lilka tests**

```bash
cd apps/lilka && bun --config=test/bunfig.toml test
```

Expected: all 59+ tests pass.

- [ ] **Step 3: Run typecheck on lilka**

```bash
cd apps/lilka && npx tsc --noEmit
```

Expected: no TypeScript errors.

- [ ] **Step 4: Verify marketplace skeleton starts**

```bash
cd apps/marketplace && timeout 5 bun run src/main.ts || true
```

Expected: output contains "Marketplace API running on port 3001" (then times out — that's fine).

- [ ] **Step 5: Verify `@lilka/shared` import works**

```bash
cd apps/marketplace && bun -e "const s = require('@lilka/shared'); console.log(Object.keys(s).filter(k => k.includes('Schema')))"
```

Expected: prints array containing `LilkaPackageSchema`, `PackageAgencySchema`, etc.

- [ ] **Step 6: Run biome check**

```bash
biome check .
```

Expected: no new lint errors.

- [ ] **Step 7: Commit lock file changes**

```bash
git add bun.lock
git commit -m "chore: update bun.lock for monorepo workspace structure"
```

---

### Task 10: Update `.gitignore`

**Files:**
- Modify: `.gitignore`

- [ ] **Step 1: Update `.gitignore` for monorepo structure**

```
node_modules
dist
.*
docs/
```

No changes needed — the patterns are generic enough to work at any directory level. `node_modules` matches `apps/lilka/node_modules` too. `dist` matches `apps/lilka/dist` too.

- [ ] **Step 2: Commit (skip if no changes)**

No commit needed — file is unchanged.

---

### Task 11: Final integration smoke test

**Files:**
- No file changes — validation only

- [ ] **Step 1: Start lilka server**

```bash
cd apps/lilka && timeout 10 bun run src/server/main.ts || true
```

Expected: server starts on port 3000 without errors.

- [ ] **Step 2: Start lilka client dev server**

```bash
cd apps/lilka && timeout 10 bun run start:client:dev || true
```

Expected: Vite starts on port 5173 without errors.

- [ ] **Step 3: Run full test suite one more time**

```bash
cd apps/lilka && bun --config=test/bunfig.toml test
```

Expected: all tests pass — same count as before the restructuring.

- [ ] **Step 4: Verify root convenience scripts**

```bash
bun run test:lilka
```

Expected: runs lilka tests via the `--filter` flag.

- [ ] **Step 5: Final commit if any cleanup was needed**

If any fixes were needed during smoke testing, commit them:

```bash
git add -A
git commit -m "fix: address smoke test issues from monorepo restructuring"
```

If no fixes needed, skip this step.
