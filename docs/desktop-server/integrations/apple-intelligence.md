# Apple Intelligence

## 1. Propósito

Integração com **Apple Intelligence / Apfel** no macOS — status de disponibilidade local para transcrição e ML on-device (Console section "Transcription").

## 2. Entidades principais

Sem entidade persistida — estado consultado em runtime via `ApfelAvailabilityService`.

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryStatus` | Query | Disponibilidade e capabilities Apfel |

## 4. Fluxos de execução

1. Console Transcription consulta `queryStatus` na abertura.
2. `QueryAppleIntelligenceStatusUseCase` verifica OS, entitlements e runtime Apfel.
3. Features de transcrição degradam gracefully se indisponível.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Recordings | transcrição pós-gravação |
| Client Console | section `transcription` |

## 6. Arquivos-chave

- `src/server/lilka/apple-intelligence/apple-intelligence.module.ts`
- `src/server/lilka/apple-intelligence/inbound/routers/apple-intelligence.router.ts`
- `src/server/lilka/apple-intelligence/domain/services/apfel-availability.service.ts`
