# Épico 01 — Correções de bootstrap/backend

Cobre três sintomas que provavelmente têm causa comum (o bootstrap do backend fica bloqueado ~7,5s
por causa do apfel, e as telas que dependem do backend/API "não abrem").

## Contexto / diagnóstico

### 1. Servidor apfel inicia e sai com status 0 (BUG confirmado)

O comando de spawn está errado: usa o subcomando `serve`, mas a CLI do apfel usa a flag `--serve`.
Com `serve` o apfel roda em modo prompt único, imprime e sai limpo (código 0); o servidor HTTP
nunca sobe. O health check então falha nas 5 tentativas, gastando ~7,5s dentro do
`onApplicationBootstrap` e atrasando a subida do NestJS.

- `src/server/lilka/apple-intelligence/domain/services/apfel-process-manager.service.ts:25`
  → `spawn('apfel', ['serve', '--port', ...])` deve ser `['--serve', '--port', ...]`.
- Health check com backoff ~7,5s: mesmo arquivo, linhas 86-104 (`waitForHealthy`).
- Seed que faz o `await` no bootstrap:
  `src/server/lilka/apple-intelligence/outbound/seed/apple-intelligence.seed.ts`.

### 2. Login lento ("Abrindo login")

"Abrindo login" é o fallback do `Suspense` do chunk lazy de `LoginPage`. A demora é o carregamento
do chunk (não auth). Agravantes: (a) a rota `/login` é a única SEM `FeatureErrorBoundary`, então se
o chunk falha o Suspense trava no fallback; (b) `AuthContext` importa `@auth0/auth0-spa-js`
estático, inchando o bundle inicial.

- `src/client/lilka/layouts/AppShell/AppShell.tsx:30` (lazy import), `:225-232` (rota /login sem boundary).
- `src/client/lilka/contexts/AuthContext.tsx` (import estático do auth0).
- `src/client/lilka/features/account/LoginPage.tsx` (página; formulário puro, sem fetch).

### 3. Não abre workshop/marketplace/gerenciamento/notificações

Rotas, componentes, imports e routers tRPC estão íntegros (arquivos deletados no git status NÃO
deixaram imports pendentes). O traço comum dos 4 destinos é que todos disparam queries tRPC contra
backend (3000) e/ou API (3001) imediatamente. Hipótese principal: backend atrasado/indisponível
(ligado ao item 1) e/ou API 3001 fora do ar; secundária: URL tRPC relativa (`/trpc`) no Electron
empacotado.

- Navegação OK: `src/client/lilka/layouts/ElectronTitlebar/ElectronTitlebar.tsx:149-152, 192-199`.
- Perfil (gerenciamento/notificações): `ElectronProfileMenu.tsx:65-82`.
- Rotas: `AppShell.tsx:165-214`.
- Marketplace depende da API 3001 (`apiTrpc`): `features/marketplace/.../MarketView.tsx:195-215, 510-523`.
- URL tRPC/relativa: `src/client/lilka/lib/config.ts`, `src/client/lilka/lib/env.ts`.

## Tasks

- [ ] 01-T1 Corrigir comando do apfel: `serve` → `--serve` em `apfel-process-manager.service.ts:25`.
- [ ] 01-T2 Tornar o startup do apfel não-bloqueante: rodar o `start()`/health check em background
      no `apple-intelligence.seed.ts` (não `await` no `onApplicationBootstrap`), e/ou reduzir o
      backoff de `waitForHealthy`. Objetivo: bootstrap do NestJS não esperar o apfel.
- [ ] 01-T3 Envolver a rota `/login` em `FeatureErrorBoundary` (igual às demais) em `AppShell.tsx`.
- [ ] 01-T4 Reduzir custo do primeiro load de `/login`: avaliar import estático de `LoginPage`
      (é pequeno) OU manter lazy com retry; tornar `@auth0/auth0-spa-js` lazy em `AuthContext.tsx`.
- [ ] 01-T5 Confirmar causa real dos 4 destinos com o app rodando (DevTools + status das portas
      3000/3001). Registrar o erro exato de runtime antes de "consertar às cegas".
- [ ] 01-T6 Se confirmado backend atrasado: validar que 01-T1/01-T2 já resolvem os 4 destinos.
- [ ] 01-T7 Se confirmado API 3001 ausente/empacotamento: definir fallback de erro melhor no
      Marketplace e/ou URLs absolutas (`VITE_TRPC_URL`/`VITE_API_URL`) em `config.ts`.

## Testes

- [ ] Smoke do backend: subir `bun run start:server:dev` e medir tempo até aceitar conexões em :3000
      (esperado: sem os ~7,5s do apfel).
- [ ] Unit/smoke do apfel manager: mockar `spawn` e asserir args `['--serve', '--port', ...]`.
- [ ] E2E/manual: abrir Workshop, Marketplace, Gerenciamento (console) e Notificações (inbox) e
      confirmar render sem erro.
- [ ] E2E/manual: medir tempo de exibição da tela de login (esperado: quase instantâneo).

## Validações

- [ ] `bunx biome check` nos arquivos tocados.
- [ ] Confirmar no log do servidor que NÃO aparece mais `apfel process exited with code 0`
      imediatamente após "Starting apfel server".
- [ ] Confirmar (macOS Apple Silicon) que `/v1/models` do apfel responde OU que a falha do apfel
      não bloqueia mais o resto do app.
- [ ] Sem regressão nas 4 telas em ambiente dev com 3000 e 3001 no ar.

## Revisões

- [ ] Revisar se tornar o apfel não-bloqueante não quebra consumidores que assumem apfel "pronto"
      no bootstrap (`apfel-availability-guard.service.ts`).
- [ ] Revisar tratamento de erro/estado de carregamento das 4 telas para o caso de backend/API off.

## Riscos / Decisões

- O item 3 precisa de reprodução com o app rodando para fechar diagnóstico (não dá para confirmar
  100% em leitura estática). Priorizar 01-T5 antes de 01-T6/01-T7.
- apfel só roda em macOS 26 + Apple Silicon + Apple Intelligence; garantir que a correção não
  introduza erro em ambientes sem suporte (guard já checa `platform === 'darwin'`).
