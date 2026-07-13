# Plano geral — Lote de melhorias Lilka

Documento-índice do lote de alterações solicitado. Cada épico tem um arquivo próprio com
Tasks, Testes, Validações, Revisões e Riscos/Decisões.

## Épicos

- [01 — Correções de bootstrap/backend (apfel, login, navegação)](01-backend-startup-fixes.md)
- [02 — Tela de Projetos + modal de criação](02-projects-screen.md)
- [03 — Página de Chat do projeto](03-chat-page.md)
- [04 — Página Cowork (performance + chat lateral)](04-cowork-page.md)
- [05 — Unificação ACP como provedor + opções dinâmicas](05-acp-agent-unification.md)

## Mapa item-do-usuário → épico

- Servidor apfel inicia e finaliza com status 0 → Épico 01
- Não abre workshop/marketplace/gerenciamento/notificações → Épico 01
- Tela de login lenta ("Abrindo login") → Épico 01
- Tela de projetos minimalista (remover textos do catálogo) → Épico 02
- Botão "Novo projeto" (fundo escuro + acentos azuis) → Épico 02
- Modal de novo projeto flutuante + remover placeholders/"opcional" → Épico 02
- Sidebar do chat: remover header interno, mover/trocar toggle, sumir por completo → Épico 03
- Remover "rascunho" do histórico + persistir texto + ícone de lápis → Épico 03
- Filtros (agência/agente/meta) como dropdown ao lado da busca → Épico 03
- Remover "🧠 MemPalace" → Épico 03
- Mover os três pontinhos para a sidebar (hover) → Épico 03
- Estado vazio → logo do Lilka + logo como ícone do app → Épico 03
- Composer: dropdowns de tipo (agente/agência/meta) + inputs por tipo → Épico 03
- Botão enviar redondo, só ícone → Épico 03
- Cowork lento para abrir pastas/arquivos → Épico 04
- Chat lateral do Cowork com paridade ao chat principal → Épico 04
- ACP vira agente normal / provedor de IA → Épico 05
- Opções dinâmicas por ACP na tela de edição do agente → Épico 05

## Sequenciamento sugerido

```mermaid
flowchart TD
  E01[Epico01 Bootstrap/backend] --> E02[Epico02 Projetos]
  E01 --> E03[Epico03 Chat]
  E03 --> E04[Epico04 Cowork chat lateral]
  E01 --> E04b[Epico04 Performance Cowork]
  E05[Epico05 ACP como provedor] -.decisao de produto.-> E03
```

Ordem recomendada por risco/valor:

1. Épico 01 (destrava tudo: backend, navegação, login) — baixo risco, alto valor.
2. Épico 04 performance (baixo risco, alto valor percebido).
3. Épico 02 (UI isolada, baixo risco).
4. Épico 03 (UI ampla, risco médio; concentra a maior parte do trabalho de front).
5. Épico 04 chat lateral (depende do 03 para reaproveitar componentes).
6. Épico 05 (arquitetura; alto risco; exige decisão de produto — ver abaixo).

## Decisões (confirmadas pelo usuário em 2026-07-09)

1. **Épico 05 — ACP como provedor: CONFIRMADO.** Vamos mudar o contrato:
   - O ACP passa a **receber memory context do Lilka** (hoje é pulado no ramo ACP).
   - **Modelo**: depende do ACP. Se o ACP permitir seleção de modelo, o agente deve receber modelo —
     mas **não** vindo do seletor de modelo/provider do Lilka (`ModelEntity`/`ProviderEntity`), e sim
     dos **campos personalizados do próprio ACP** (ou seja, via as opções dinâmicas da CHANGE B —
     `session/new`/`session/set_model` com o valor escolhido a partir do descriptor do ACP).
   - Isso amarra CHANGE A e CHANGE B: para agentes com backend ACP, não existe seleção de modelo
     "genérica" do Lilka — o "modelo" é apenas mais uma opção dinâmica do ACP.
   - Atualizar `AGENTS.md` + a skill `lilka-memory-improvement-workflow` como parte do épico
     (05A-T8), documentando o novo contrato (memory sim, model só via campos do próprio ACP).
2. **Logo (Épico 03): RESOLVIDO.** O asset já existe em `assets/ffc69df1-c576-42d3-95fb-3909719c48f9.png`
   (espiral branca sobre fundo azul-marinho sólido, sem transparência). Usar esse arquivo como base
   para: (a) o estado vazio do chat e (b) o ícone do app (`build/icon.icns/.ico/.png` +
   `electron-builder.yml`). Ponto de atenção para a execução: por não ter fundo transparente, avaliar
   se precisa de uma variante "só o traço branco" para uso dentro de contêineres claros da UI, e gerar
   os tamanhos/formatos exigidos pelo electron-builder (multi-resolução para `.icns`/`.ico`).
3. **Épico 03 — composer com tipos: CONFIRMADO — opção (a).** O dropdown de tipo dentro/junto do
   composer deve **alternar os formulários** (`GoalCreateForm` para meta, `AgencyTaskCreateForm` para
   agência, `ChatComposer` padrão para agente), em vez de só decidir o tipo na tela de nova conversa.
4. **Épico 04 — paridade do chat lateral: CONFIRMADO — paridade de dados (Opção B), com uma ressalva.**
   Migrar de `useAgencyChat` (efêmero) para `useConversationStream` (persistido), MAS:
   - O painel lateral do Cowork **não precisa mostrar uma lista/histórico de conversas** (sem
     `ChatSidebar`-like dentro do dock).
   - A conversa criada ali **deve ser persistida como uma conversa normal** e aparecer no histórico
     principal do Chat (mesma tabela/API, mesma superfície de listagem em `ChatPage`/`ChatSidebar`),
     não um dado isolado do Cowork.

## Convenções de validação (todos os épicos)

- `bunx biome check <arquivos tocados>` antes de fechar cada task.
- Regenerar tRPC quando routers/DTOs mudarem.
- Rodar os testes E2E/integração da área tocada (ver arquivos em `test/e2e/lilka/**`).
- Verificar prompts/estado runtime em `~/.lilka/lilka.db` quando o item toca prompt/agent persistido.
