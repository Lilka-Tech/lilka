# Recordings

## 1. Propósito

Persiste metadados de **gravações de tela/sessão** por projeto — paths de arquivo, duração e labels para revisão posterior (análise, QA, memória).

## 2. Entidades principais

**`RecordingEntity`** (`recordings/domain/entities/recording.entity.ts`):

- `id`, `projectId`, `title`, `filePath`
- `durationMs`, `createdAt`, metadados opcionais

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `listByProject` | Query | Gravações do projeto |
| `createRecording` | Mutation | Registra nova gravação |
| `deleteRecording` | Mutation | Remove registro (e arquivo via storage service) |

## 4. Fluxos de execução

1. Cliente Electron captura tela → salva arquivo via `recording-storage` → `createRecording` persiste metadados.
2. UI de projetos lista gravações; delete remove DB + arquivo local.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Projects | escopo `projectId` |
| Apple Intelligence | transcrição opcional pós-gravação |
| Client ProjectRecordingsSection | UI |

## 6. Arquivos-chave

- `src/server/lilka/recordings/recordings.module.ts`
- `src/server/lilka/recordings/inbound/routers/recording.router.ts`
- `src/server/lilka/recordings/domain/entities/recording.entity.ts`
- `src/server/lilka/recordings/domain/services/recording-storage.ts`
