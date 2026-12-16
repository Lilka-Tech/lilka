<!-- lilka-memory-v1 {"id":"1631d695-c896-4dbf-b7e1-b5881598aa4c","title":"biome-and-di-guardrails.md","deleted":false,"createdAt":"2026-12-16T03:52:39.831Z"} -->
# Convenções · Biome e NestJS DI

## Por que nunca rodar Biome sem `--config-path`
O `biome.json` do projeto em `src/infrastructure/repo/configs/biome.json` desabilita `useImportType` nos serviços NestJS porque `emitDecoratorMetadata` precisa das referências de classe em runtime para resolver DI nos construtores.

Sempre execute:
```bash
bunx biome check --config-path src/infrastructure/repo/configs/biome.json
```

O teste `test/unit/server/lilka/bootstrap/nestjs-di-imports.test.ts` valida automaticamente todos os `@Injectable()` contra `import type` acidental.
