# Issue: Background Computer Use real (cursores paralelos, sem sequestrar o ponteiro) no macOS

**Status:** ENTREGUE (APIs públicas) — ver "Resolução" ao final
**Área:** Computer Use harness (`src/server/lilka/tools/outbound/tools/system/computer-use/`)
**Prioridade:** alta — principal gap funcional vs. Codex/Sky

## Contexto

O Lilka já tem o harness de Computer Use estilo Codex: cursor virtual flutuante
(overlay transparente do Electron), percepção AX-Tree-first, permissões por-app e
suporte macOS/Windows. O que ainda **não** temos é o recurso headline do Codex no
macOS: **background use com cursores paralelos** — operar apps sem trazer para o
foreground e **sem sequestrar o cursor físico do usuário**, permitindo múltiplos
agentes trabalhando em apps diferentes ao mesmo tempo enquanto o usuário continua
usando a máquina.

## Problema

O input hoje passa por `@jitsi/robotjs` (`src/.../computer-use/input/input.service.ts`),
que sintetiza eventos **globais** via CGEvent postados no HID stream do sistema.
Consequências:

- Ao clicar/mover/arrastar, o **cursor físico real** do usuário se move. O overlay
  virtual anima junto, mas o ponteiro do sistema também vai.
- Se o usuário estiver digitando ou mexendo o mouse ao mesmo tempo, há conflito
  direto de input.
- **Não é possível** rodar múltiplos agentes controlando apps distintos em
  paralelo — existe um único ponteiro global compartilhado.

Na prática, o modo atual é adequado para "o usuário pede e observa" (foreground
supervisionado), mas não para "roda em background enquanto eu trabalho em outra
coisa", que é o pitch central do Codex.

O código já documenta essa degradação em
`src/server/lilka/tools/outbound/tools/system/computer-use/input/overlay-sink.ts`
(o `mode` é `background` no macOS, mas o input real ainda é global).

## Como o Codex/Sky resolve

Duas técnicas nativas do macOS que o robotjs não expõe:

1. **`AXUIElementPerformAction`** (Accessibility API): aciona um elemento
   diretamente (ex.: `AXPress` num botão, `AXConfirm`, setar `AXValue` num campo)
   **sem precisar de coordenada nem mover o cursor**. Já temos a AX tree
   estruturada (`perception/mac-accessibility.provider.ts`), que é a metade
   difícil — falta a camada de **atuação**.
2. **`CGEventPostToPid`** (Quartz Event Services): posta um evento de input
   **direcionado a um PID específico** em vez do stream global. Permite clique/tecla
   "só para aquele app" sem afetar o ponteiro do usuário, e habilita paralelismo
   (cada agente atua sobre um PID diferente).

## Solução proposta (a explorar)

### Camada de atuação nativa
Escrever um addon nativo (Objective-C++/Swift via N-API/node-gyp, ou Swift + FFI)
que exponha ao servidor:

- `axPerformAction(pid, elementRef, action)` — aciona via acessibilidade.
- `axSetValue(pid, elementRef, value)` — preenche campos sem digitar globalmente.
- `postEventToPid(pid, event)` — clique/tecla direcionados via `CGEventPostToPid`.
- Resolução de `elementRef` a partir do nó da AX tree que já coletamos (hoje
  guardamos `role/name/value/bounds`; precisaríamos também carregar/re-resolver o
  `AXUIElementRef` do elemento-alvo).

### Integração no harness
- Introduzir uma `InputStrategy` selecionável:
  - `global` (atual, robotjs) — fallback e Windows.
  - `targeted-macos` (novo addon) — background real no macOS.
- `InputService` escolhe a estratégia por plataforma/capacidade; o overlay
  continua animando o cursor virtual para dar feedback visual, mas o input real
  não toca o ponteiro do usuário.
- Preferir atuação via AX (`AXPress`) quando o alvo veio de `findElement` (temos o
  elemento); cair para `CGEventPostToPid` por coordenada quando só temos posição.

### Paralelismo (cursores múltiplos)
- Um overlay por agente/tarefa (cor distinta), cada um sobre o PID que está
  operando. O bridge/porta atual (`cursor-overlay-bridge.ts`) já suporta múltiplas
  mensagens; faltaria identidade de cursor (ex.: `cursorId`) nos comandos de
  overlay e no `CursorOverlay` para desenhar N cursores.

## Riscos / considerações

- Addon nativo aumenta a complexidade de build/empacotamento (node-gyp por arch,
  assinatura no macOS). Avaliar prebuilds por arquitetura.
- Nem todo app expõe boas ações de acessibilidade; manter fallback por coordenada.
- `CGEventPostToPid` tem comportamento variável entre apps (alguns ignoram eventos
  não vindos do HID). Validar com um conjunto de apps reais (Safari, Music, Finder,
  apps Electron, etc.).
- Requer permissão de Accessibility concedida (já checamos em
  `permissions/system-permission.check.ts`).

## Escopo NÃO incluído

- Windows: não há caminho limpo para background na mesma sessão (o próprio Codex
  assume foreground). Fora do escopo desta issue.

## Pontos de partida no código

- `input/input.service.ts` — onde a estratégia de input seria injetada.
- `input/overlay-sink.ts` — onde o `mode` e a limitação já estão documentados.
- `perception/mac-accessibility.provider.ts` — de onde viriam os `AXUIElementRef`.
- `service.factory.ts` — onde selecionar a estratégia por plataforma.
- `cursor-overlay.ts` / `cursor-overlay-bridge.ts` — para múltiplos cursores.


---

## Resolução (entregue)

Implementada a camada de **atuação nativa direcionada por PID/AX no macOS**
usando **apenas APIs públicas** (decisão explícita: sem SkyLight/SPI privada),
com degradação segura e observável, e **cursores paralelos**.

### Entregue

- **Addon nativo** (`src/infrastructure/native/computer-use`, Rust/napi-rs,
  espelha o `harness-fs`; build `bun run build:computer-use`):
  - `CGEventPostToPid` para clique/tecla/drag/texto direcionados a um PID sem
    mover o ponteiro físico (`mac_input.rs`, Quartz público via `core-graphics`).
  - `AXUIElementPerformAction` / `AXUIElementSetAttributeValue` para acionar/
    preencher um elemento diretamente, sem coordenada (`ax.rs`,
    ApplicationServices público). `getAxElements` retém `AXUIElementRef` numa
    tabela por-snapshot (TTL 120s + GC), expõe `elementId` opaco, valida
    staleness e libera com `releaseSnapshot`.
- **`InputStrategy` selecionável** (`input/input.strategy.ts`): `GlobalRobotStrategy`
  (robotjs, fallback universal + Windows) vs. `TargetedMacStrategy`
  (`input/targeted-mac.strategy.ts`). `service.factory` escolhe por plataforma +
  disponibilidade do addon. Cascata: AX → `CGEventPostToPid` → fallback global.
  O `mode` real é reportado por ação (`background-ax`/`background-cg`/
  `foreground-fallback`/`foreground-global`).
- **Percepção retém handle**: `computer_get_accessibility_tree` com `findElement`
  captura um snapshot AX nativo e devolve `snapshotId`/`elementId` para atuação
  via AX — independente do caminho AppleScript (funciona mesmo quando o
  AppleScript falha, sinalizado como `treeError`).
- **Cursores paralelos**: `cursorId` propaga server → port → adapter → bridge →
  `CursorOverlay`, que desenha N cursores com cores distintas estáveis e GC por
  TTL. Um `hide` isola um cursor; a janela só fecha no último.
- **Segurança**: deny-list (terminais/Lilka) checada antes de qualquer atuação
  direcionada. Accessibility é um grant TCC de runtime (não entitlement),
  reportado por `computer_check_system_permissions`.
- **Build/empacotamento**: `build-desktop-runtime` compila e copia o addon para
  `runtime/native/computer-use.node`; `electron-builder` empacota/assina/notariza;
  smoke test confirma presença + carregabilidade. Compila em todos os SOs
  (não-macOS = stub `isAvailable()===false`).

### Fora de escopo (por decisão)

- **SkyLight SPI privada** (`SLEventPostToPid`, focus-without-raise, primer click,
  `_AXObserverAddNotificationAndCheckRemote`): NÃO usada. É o que o Codex/cua-driver
  usam para alcançar **web content de Chromium/Electron** e manter árvores AX de
  apps ocultos. Optou-se por APIs públicas apenas (menor risco de quebra entre
  versões do macOS e sem impacto de notarização).
- **Consequência**: cliques por **coordenada** em web content de Chrome/Electron
  (Slack, VS Code, Discord…) e em **canvas/engines** (Blender, Unity…) são filtrados
  e portanto **degradam para `foreground-fallback`** (o ponteiro se move). A atuação
  por **AX** (menus, botões de toolbar nativos) desses apps continua funcionando.
- **Windows**: permanece foreground (igual ao Codex). Sem mudança.

### Verificado (macOS arm64)

- `AXPress` real na Calculadora via caminho de tool alterou o display (`0` → `99`),
  sem coordenada e sem mover o ponteiro; `computer_click` com `snapshotId`/`elementId`
  retornou `mode: 'background-ax'`.
- `CGEventPostToPid` não faz warp do ponteiro global (5 cliques → ~1px de drift).
- Snapshot lifecycle (capture/count/release), seleção de estratégia, deny-list,
  cursores paralelos e smoke de empacotamento cobertos por testes automatizados.
