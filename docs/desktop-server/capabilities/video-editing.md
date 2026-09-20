# Video Editing

## 1. Propósito

Serviços de **edição de vídeo** usados pelas tools de sistema `video-editing.*` — compilação de timeline, detecção de silêncio, render e review. Não expõe router tRPC próprio; é consumido via `ToolsModule`.

Também existe seed de agency canônica de video editing em `VideoEditingAgencySeed`.

## 2. Entidades principais

Schemas compartilhados em `src/server/shared/schemas/video-editing.schema.ts` (`VideoIR`, `EditDecisions`, `ReviewResult`, etc.).

## 3. Procedures tRPC

Nenhuma — capacidade exposta apenas como **tools** (`VideoEditingToolsProvider`).

## 4. Fluxos de execução

1. Agente com permissão chama tools de vídeo (ex.: compilar timeline, renderizar).
2. `VideoCompilerService` / `TimelineMapperService` transformam material bruto em decisões de edição.
3. `SilenceDetectionService` detecta trechos silenciosos.
4. `VideoRendererService` produz output final.
5. `ReviewRouterService` avalia qualidade do corte (quality loop em workflows dedicados).

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Tools | `VideoEditingToolsProvider` registra tools no catálogo |
| Agencies | `VideoEditingAgencySeed` — workflow canônico |
| Recordings | material de entrada (gravações de tela) |

## 6. Arquivos-chave

- `src/server/lilka/video-editing/video-editing.module.ts`
- `src/server/lilka/tools/outbound/tools/system/video/video-editing.tools.ts`
- `src/server/lilka/agencies/outbound/seed/video-editing-agency.seed.ts`
