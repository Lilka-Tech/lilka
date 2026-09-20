# User Settings

## 1. Propósito

Preferências **locais do usuário** — settings persistidos, preferências de modelo e sync com conta cloud remota.

## 2. Entidades principais

- **`UserSettingsEntity`** — blob de preferências UI/runtime
- **`ModelPreferenceEntity`** — ordem/favoritos de modelos

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryUserSettings` | Query | Settings (id opcional) |
| `updateUserSettings` | Mutation | Atualiza |
| `addModelPreference` / `removeModelPreference` | Mutation | Preferências de modelo |
| `queryModelPreferences` | Query | Lista preferências |
| `saveRemotePreferences` | Mutation | Push para cloud |
| `syncActiveAccount` | Mutation | Pull da cloud API users |

## 4. Fluxos de execução

1. Settings page altera preferências locais.
2. Login cloud → `syncActiveAccount` merge preferences revision.
3. Model picker usa `queryModelPreferences` para ordenação.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Cloud API Users | sync remoto |
| Models | preferences |
| Client Settings | UI |

## 6. Arquivos-chave

- `src/server/lilka/user-settings/user-settings.module.ts`
- `src/server/lilka/user-settings/inbound/routers/user-settings.router.ts`
- `src/server/lilka/user-settings/domain/entities/user-settings.entity.ts`
