# Filesystem

## 1. Propósito

API tRPC de **operações de arquivo** escopadas ao projeto — listagem, leitura/escrita, busca, diff e manipulação de diretórios com validação de paths dentro do sandbox do projeto.

## 2. Entidades principais

- **`FilesystemEntryEntity`** / **`FilesystemDirectoryEntryEntity`** — metadados persistidos quando necessário (cache/listagens)
- Respostas DTO: `DirectoryListingResponse`, `FilesystemResponse` — não são aggregate roots de domínio rico

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `listDirectory` | Query | Lista diretório |
| `readFile` | Query | Lê texto |
| `readFileBinary` | Query | Lê binário (base64) |
| `getFileStat` | Query | Metadados do arquivo |
| `searchFiles` | Query | Busca por padrão |
| `diffFiles` | Query | Diff entre paths |
| `writeFile` | Mutation | Escreve texto |
| `writeFileBinary` | Mutation | Escreve binário |
| `deleteFile` | Mutation | Remove arquivo |
| `createDirectory` | Mutation | Cria diretório |
| `deleteDirectory` | Mutation | Remove diretório |
| `movePath` | Mutation | Move/renomeia |
| `copyPath` | Mutation | Copia |

## 4. Fluxos de execução

1. Cliente (editor de arquivos, tools) resolve path relativo ao projeto.
2. Use-cases validam symlinks e escape de sandbox.
3. Tools operacionais (`read_file`, `write_file`, etc.) delegam aos mesmos serviços.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Tools | ferramentas workspace de arquivo |
| Projects | root path do sandbox |
| Knowledge Labs | ingestão de arquivos |
| LSP | rootPath para language server |
| Git Status | paths monitorados |

## 6. Arquivos-chave

- `src/server/lilka/filesystem/filesystem.module.ts`
- `src/server/lilka/filesystem/inbound/routers/filesystem.router.ts`
- `src/server/lilka/filesystem/domain/use-cases/`
