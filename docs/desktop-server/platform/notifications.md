# Notifications

## 1. Propósito

**Notificações in-app** — persistência, contagem unread, preferências e marcação de leitura.

## 2. Entidades principais

- **`NotificationEntity`** — `id`, `type`, `payload`, `readAt`
- **`NotificationPreferencesEntity`** — toggles por categoria

## 3. Procedures tRPC

| Procedure | Tipo | Descrição |
|-----------|------|-----------|
| `queryNotifications` | Query | Lista paginada |
| `countUnread` | Query | Contagem unread |
| `markAsRead` | Mutation | Marca IDs como lidas |
| `markAllAsRead` | Mutation | Marca todas |
| `getPreferences` | Query | Preferências |
| `updatePreferences` | Mutation | Atualiza toggles |

## 4. Fluxos de execução

1. Eventos de sistema (task complete, marketplace, etc.) criam notifications via service interno.
2. Cliente polling/query atualiza badge unread.
3. Preferências filtram categorias na criação.

## 5. Integrações com outros módulos

| Módulo | Motivo |
|--------|--------|
| Tasks | notificações de conclusão |
| Marketplace Catalog | updates de instalação |
| Client AppShell | badge UI |

## 6. Arquivos-chave

- `src/server/lilka/notifications/notifications.module.ts`
- `src/server/lilka/notifications/inbound/routers/notification.router.ts`
- `src/server/lilka/notifications/domain/entities/notification.entity.ts`
