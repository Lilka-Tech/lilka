/**
 * Divergência consciente do monorepo-architecture spec: o spec define atoms
 * como shadcn/ui sob `components/ui/`. Lilka mantém uma pasta paralela
 * `components/atoms/` para primitives customizados do design-system (Chip,
 * Dot, Icon, Button, Kbd, Tooltip) que antecedem a adoção do shadcn.
 * Ambas coexistem: `ui/` carrega componentes shadcn; `atoms/` carrega os
 * tokens customizados. Novos componentes devem ir para `ui/` sempre que
 * possível; só adicione aqui quando não houver equivalente shadcn.
 */
export * from './Button';
export * from './Chip';
export * from './ConversationKindBadge';
export * from './Dot';
export * from './Icon';
export * from './Kbd';
export * from './Tooltip';
