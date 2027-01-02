# Profiling — Reescrita do Website Lilka (`website-rewrite`)

> Levantamento técnico, editorial e de produto para embasar a reescrita de `lilka.tech` ([src/client/website/](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website)).
> Este documento consolida o estado real do site, as propostas de intenção e marca, e as funcionalidades verificadas no aplicativo, sem alterar código nesta etapa.

---

## 1. Resumo Executivo e Fontes Analisadas

**Dor relatada:** o site atual acumula textos que parecem desconexos e repetitivos, sem fazer jus às features nem à amplitude real do aplicativo Lilka.

**Diagnóstico em uma frase:** a landing atual (`1.871` palavras) repete apenas 3 ideias em 9 blocos quase idênticos, promove um utilitário interno (`search_tools` / `call_tool`) contra a própria regra de marca, deixa cerca de 80% das capacidades reais do app invisíveis, carrega erros factuais (`call_tool` inexistente no runtime, `v1.0` no rodapé) e exibe screenshots com áreas vazias e erro visível (`Session unavailable`).

### Fontes verificadas

#### Código e conteúdo do website atual
- Rotas, SEO e casca: [App.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/App.tsx), [seo.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/seo.ts), [index.html](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/index.html), [sitemap.xml](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/public/sitemap.xml), [config.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/config.ts).
- Landing Page e componentes: [LandingPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/LandingPage.tsx), [landing.pt.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/copy/landing.pt.ts), [LineUseCasesSection.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/LineUseCasesSection.tsx), [LandingVisuals.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/LandingVisuals.tsx), [landing-media.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/landing-media.ts), [LandingBrand.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/LandingBrand.tsx), [WebsiteBackground.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/WebsiteBackground.tsx), [DownloadDialog.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/DownloadDialog.tsx).
- Demais páginas: [CompanyPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/CompanyPage.tsx), [company.en.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/copy/company.en.ts), [SecurityPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/SecurityPage.tsx), [PapersPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/PapersPage.tsx), [PaperDetailPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/PaperDetailPage.tsx), [ContributePage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/ContributePage.tsx), [ContributorsPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/ContributorsPage.tsx), [LegalPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/LegalPage.tsx), [legal-content.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/legal-content.tsx), [SiteHeader.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/SiteHeader.tsx), [SiteFooter.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/SiteFooter.tsx).
- Testes e pipeline de mídia: [LandingPage.dom.test.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/test/unit/client/website/LandingPage.dom.test.tsx), [check-bundle.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/check-bundle.mjs), [seed.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/demo/seed.mjs), [capture.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/screenshots/capture.mjs) e os 4 PNGs em [public/images/](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/public/images) (inspecionados visualmente).

#### Propostas de intenção, marca e tese
- **Google Doc `Lilka`** (`1E9k4Jy4wKprdfB-PgYhVFWlKnQc9FowTV03yVuEZQ_M`, modificado em `2026-12-25`, `~16,6 KiB`): tese de produto, Regra dos 90%, Processo Kafka, Release Contract, Glossário Travado, 3 Pilares, ICP, posicionamento e início do Planejamento de Marketing.
- **Google Doc `Lilka — Definição de Marca & Sistema Visual (v1)`** (`1cGTyld_efQSGFeR0WFmkHcpqQnxZb8BuMUWVhqGQOgE`, v1.1, modificado em `2026-12-29`, `~16,5 KiB`): posicionamento flat single-accent, o que o Lilka rejeita, glossário, tokens de cor (`#000000`, `#111111`, `#CBD500`, `#386641`, `#F2F2F2`, `#8A8A8A`, `#1F1F1F`, `#E05252`), tipografia (`Oswald`, `DM Sans`, monospace) e variantes do monograma `lk`.
  - *Limite de leitura registrado:* o conector `google-personal/docs_get` falhou com `403` (Google Docs API desabilitada no projeto GCP), e `google-personal/drive_download_file` salva fora deste Mac (gateway em `mac-ia`) retornando apenas `textPreview` truncado em `~8 KiB`. Portanto, a segunda metade de `Lilka` (incluindo as seções 3–8 da proposta original de LP) e a parte final de `Definição de Marca (v1)` (após a seção 4) **não foram lidas na íntegra**. O usuário confirmou que não é necessário recuperar esses trechos truncados.
- **Stitch Board** (`projects/1644059434180584599`, screen `925c507bac0b443cbcb1ab5e101fcc21`): `designMd` e HTML completo da LP v1 usados como base do redesign anterior.
- **Histórico de redesign:** [plan.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/brand-redesign-v1/plan.md) e [findings.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/brand-redesign-v1/findings.md).
- **Google Doc `Especificação Agnóstica de Tools, MCP, Agentes e Agências (Lilka)`** (`1DQn_wRrjbf8BRS7tyVhY-zoKSylcCbgFjHcBhPqJKD8`, `2026-11-24`, leitura integral de `8.005` bytes).
- **Papers, backend de Papers e evidência empírica:** [initial-papers.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/outbound/seed/initial-papers.data.ts) (`harness-como-multiplicador-de-modelos` e `processos-e-pessoas-na-era-da-ia`), [paper.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/domain/entities/paper.entity.ts), [papers.controller.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/inbound/controllers/papers.controller.ts), [papers-api.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/lib/papers-api.ts) e [pareto-thesis-report.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/lilka-robustness-plan/pareto-thesis-report.md).

#### Aplicativo real verificado no repositório
- Versão e scripts: [package.json](file:///Users/caleul/Documents/Work/Projects/lilka/package.json) (`version: "0.2.0"`), [README.md](file:///Users/caleul/Documents/Work/Projects/lilka/README.md).
- Runtime e contratos: [discovery-runtime.definitions.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/tools/runtime/discovery-runtime.definitions.ts), [TOOLS.md](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/TOOLS.md), [KNOWLEDGE-LABS.md](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/knowledge-labs/KNOWLEDGE-LABS.md), [providers.config.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/providers/outbound/seed/providers.config.ts), [main.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/main.ts).
- Navegação e superfícies: [console-navigation.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/console-navigation.ts), [harness.types.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/projects/harness/harness.types.ts), [HarnessLayout.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/projects/harness/HarnessLayout.tsx).
- Skills e entregas recentes: [lilka-harness-engineer](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-harness-engineer/skill.md), [lilka-agent-agency-architect](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-agent-agency-architect/skill.md), [lilka-memory-expert](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-memory-expert/skill.md), [lilka-work-browser](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-work-browser/skill.md), [lilka-workspace-manager](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-workspace-manager/skill.md), auditoria de 51 telas em [screenshots/lilka-audit/README.md](file:///Users/caleul/Documents/Work/Projects/lilka/screenshots/lilka-audit/README.md) e relatórios `findings.md` em `.agents/work/`.

---

## 2. Raio-X do Website Atual (`src/client/website/`)

### 2.1 Rotas publicadas (`App.tsx` + `seo.ts` + `sitemap.xml`)

| Rota | Componente | Idioma (`lang`) | SEO (`robots`) | Copy / Origem | Observações de shell e estilo |
| --- | --- | --- | --- | --- | --- |
| `/` | `LandingPage` | `pt-BR` | `index, follow` | [landing.pt.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/copy/landing.pt.ts) | 9 seções, visual flat v1 (`lilka-landing.css`). |
| `/lilka` | `LandingPage` | `pt-BR` | `index, follow` | `landing.pt.ts` | Mesma landing de `/`, sem conteúdo diferenciado. |
| `/company` | `CompanyPage` | `en` | `index, follow` | [company.en.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/copy/company.en.ts) | Usa `SiteHeader` / `SiteFooter` antigos; posicionamento diferente da LP. |
| `/papers` | `PapersPage` | `pt-BR` | `noindex, follow` | API `:3001/v1/papers` | Fora do `sitemap.xml`; shell flat v1 (`PapersHeader` + `papers.css`). |
| `/papers/:slug` | `PaperDetailPage` | `pt-BR` | `noindex, follow` | API `:3001/v1/papers/:slug` | Leitor Markdown GFM com sumário e bloco de benchmarks. |
| `/security` | `SecurityPage` | `en` | `index, follow` | Inline no TSX | Usa `LegalHeader` / `LegalFooter` (imagem `logo.png` antiga); tom honesto de *developer preview*. |
| `/privacy` | `LegalPage` | `en` | `index, follow` | [legal-content.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/legal-content.tsx) | Shell legal legado. |
| `/retention` | `LegalPage` | `en` | `index, follow` | `legal-content.tsx` | Shell legal legado. |
| `/terms` | `LegalPage` | `en` | `index, follow` | `legal-content.tsx` | Shell legal legado. |
| `/contribute` | `ContributePage` | `en` | `index, follow` | `contribution-agreement.ts` | Shell legal legado; formulário para gerar declaração CLA no PR. |
| `/cla` | `ContributePage` | `en` | `noindex, follow` | `contribution-agreement.ts` | Alias canônico para `/contribute`. |
| `/contributors` | `ContributorsPage` | `en` | `index, follow` | `contributors.ts` | Shell legal legado; créditos públicos. |

### 2.2 Anatomia da Landing Page atual (`landing.pt.ts` — 265 strings, 1.871 palavras)

| # | Seção (`id`) | Título atual | Mídia / Componente | Tema principal |
| --- | --- | --- | --- | --- |
| 1 | `#produto` | *Um sistema vivo para trabalho real.* | `lilka-lines-current` | Hero + 3 pilares (`100% Transparente`, `Tools e Hooks Claros`, `Versionado no Git`). |
| 2 | `#features` | *O essencial fica explícito. Nada escondido atrás de abstrações.* | Lista numerada `01–05` | Lines/Stations, Context-switch, Tools dinâmicas, Git `.agents/`, Hooks TS. |
| 3 | `#transparencia` | *Você vê tudo o que o agente vê.* | `lilka-workflow-current` | Gerenciador visual de harness e cadeia `send_task`. |
| 4 | `#tools` | *Você edita as tools. Você define os limites.* | `lilka-hooks-current` | `search_tools` + `call_tool`, ACLs por station, hook packs TS. |
| 5 | `#lines` | *Não é chat de grupo. É linha de produção.* | Diagrama estático `01→04` | Conceitos `Line`, `Station` e `send_task`. |
| 6 | `#casos-de-uso` | *Feito para entregas reais, não caixas-pretas.* | Grid 2×2 + tabela | 4 casos genéricos + tabela "Sem Mágica" repetindo os mesmos 5 eixos. |
| 7 | `#fluxos-lines` | *Do ciclo manual de chat a uma única Line autônoma.* | `LineUseCasesSection` (2 abas) | Fluxo `Engenharia de Software` vs `Edição de Vídeo Agêntica`. |
| 8 | `#dotagents` | *Não fica preso no seu PC. Vive no seu Git.* | `lilka-git-diff-current` | `.agents/`, `~/.agents/`, PRs e 4 pílulas. |
| 9 | `#download` | *Troque a improvisação por processo real.* | `DownloadDialog` | Download macOS/Windows/Linux + rodapé `v1.0`. |

### 2.3 Peso técnico e resquícios legados ainda acoplados
- [App.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/App.tsx) importa `landing.css` (`923` linhas) globalmente, enquanto [LandingPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/LandingPage.tsx) carrega `lilka-landing.css` (`1.716` linhas). Ao todo, `src/client/website/` soma `8.149` linhas.
- [run-ledger.generated.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/copy/run-ledger.generated.ts) (com dados antigos do projeto `Northwind Billing` / `Collector`) e os 4 tours em vídeo (`public/assets/tours/{transparency,context,agencies,permissions}.{mp4,webm,jpg,json}`) **não são renderizados** em nenhuma rota atual, mas continuam obrigatórios em [check-bundle.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/check-bundle.mjs) e `tours/check.mjs`.

---

## 3. Proposta de Intenção Consolidada (Tese, Marca, ICP e Regras)

| Dimensão | Intenção definida nos documentos-fonte |
| --- | --- |
| **O que é o Lilka** | Workspace desktop e runtime agêntico *local-first*, construído sobre o padrão aberto/agnóstico dotagents (`.agents/` e `~/.agents/`), com foco em **clareza, controle e simplicidade**. |
| **Tese 1 — Regra dos 90% & Processo Kafka** *(Doc `Lilka`)* | ~90% do output gerado puramente por IA sem processo vira retrabalho/lixo. O uso atual de agentes escala um "Processo Kafka": etapas opacas, aprovações confusas e erros em cadeia onde ninguém sabe qual regra gerou qual decisão. |
| **Tese 2 — Processo como regra** *(Paper 1)* | Garantias críticas não devem depender de "boa vontade probabilística" no prompt; precisam virar mecanismos do harness (`Lines`, `Stations`, `send_task`, permissões, hooks, gates). Assim, modelos econômicos alcançam entregas confiáveis com melhor custo-benefício (assumindo trade-off honesto de latência/tokens). **Ressalva:** [pareto-thesis-report.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/lilka-robustness-plan/pareto-thesis-report.md) marca a tese como `PARTIALLY_PROVEN`; **não** publicar números de benchmark como concluídos. |
| **Tese 3 — Pessoas e remoção de atrito** *(Paper 2)* | Quando operacionalizar processo vira gerenciar IA, o diferencial volta para pessoas com domínio técnico que delegam execução sem terceirizar entendimento e ajustam o próprio processo continuamente. |
| **`UI = Arquivo`** *(Doc Marca v1.1)* | Tudo que se edita no gerenciador visual espelha texto plano versionável no Git (`.agents/` no projeto, `~/.agents/` local), sem banco proprietário nem lock-in. |
| **ICP** *(Doc `Lilka`)* | Engenheiros sêniores, tech leads, arquitetos e fundadores técnicos que já usam agentes via CLI/IDE e esbarram em confiabilidade, perda de contexto, viés de confirmação e falta de padronização no time. |
| **O que rejeita** | Wrappers de chat amnésicos, chats em grupo de bots, clones visuais no-code tipo n8n e *AI slop* (3D genérico, gradientes neon, caixas aninhadas, promessas de "autonomia mágica 10x"). |
| **Recorte de entrada sugerido** *(Doc `Lilka`)* | Demonstrar na prática o caso de code review / entrega com separação de papéis (quem implementa não valida), antes de expandir para outros domínios. |
| **Vocabulário obrigatório** | `Lilka`, `Lines`, `Stations`, `send_task`, `dotagents`, `.agents/`, `~/.agents/`, `Clareza`, `Controle`, `Simplicidade`, `Local-first`. |
| **Vocabulário proibido** | `Agência`/`Agências`, `Fluxo no-code`, `Autonomia mágica`, `Inteligência 10x`, marcas descontinuadas (`Katec`), `lilka.app` como nome do app, travessões (`—`/`–`) no copy da LP. |
| **Regra de descoberta de tools** *(Doc `Lilka`)* | **Peso mínimo de discovery:** busca dinâmica de ferramentas é utilitário auxiliar para economizar contexto, **jamais protagonista de marketing ou da arquitetura**. |
| **Identidade visual** *(Doc Marca v1.1)* | Flat single-accent (`#000000`, `#111111`, `#CBD500`, `#386641`, `#F2F2F2`, `#8A8A8A`, `#1F1F1F`, `#E05252`), `Oswald` + `DM Sans` + monospace offline, no máximo 1 CTA preenchido em `#CBD500` por dobra, telas reais do app e zero árvore ASCII `.agents/` na UI do site. |

---

## 4. Diagnóstico Crítico — Por que o Site Atual Parece "Jogado"

### 4.1 Saturação e repetição sem progressão
Contagem literal de ocorrências em [landing.pt.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/copy/landing.pt.ts) (`1.871` palavras):
- `Station` (**31×**), `Git` (**19×**), `Lines` (**15×**), `send_task` (**12×**), `harness` (**12×**), `hooks` (**11×**), `.agents/` (**8×**), `transpar*` (**8×**), `chat` (**7×**), `search_tools` (**5×**), `call_tool` (**5×**).
- O trio `Lines + Stations + send_task` é reapresentado em **5 blocos distintos** (`#produto`, `#features 01`, `#transparencia`, `#lines`, `#casos-de-uso` + `#fluxos-lines`) praticamente no mesmo nível abstrato.
- `search_tools` + `call_tool` aparece como destaque em **4 seções**, violando diretamente a regra **"Peso Mínimo de Discovery"** do Doc `Lilka`.
- O argumento `.agents/` no Git é repetido em **4 seções** (`#produto`, `#features 04`, tabela de `#casos-de-uso`, `#dotagents`).

### 4.2 Sub-representação severa do aplicativo real
Contagem literal em `landing.pt.ts` comparada ao que já existe no código. Esses recursos (Knowledge Labs, Work Browser, CLI, A2UI, Sub-Lines, Vault, Usage, Marketplace, Triggers/Improvements e Ambient macOS) **não são o foco principal**, mas são importantes como profundidade do app e devem aparecer em camadas progressivas abaixo do eixo central:

| Capacidade real do app | Menções em `landing.pt.ts` | Impacto da omissão |
| --- | :---: | --- |
| **Knowledge Labs** (RAG híbrido local FTS5 + `sqlite-vec` + grafo) | `0` | Esconde um dos maiores diferenciais técnicos locais do app. |
| **Work Browser** isolado por projeto (WebMCP + autofill) | `0` | O app integra navegador com escopo de projeto; o site não diz uma palavra. |
| **Terminais PTY + Explorer + Monaco + Viewers Office/PDF** | `0` | Quem visita acha que o Lilka é só um painel de config de prompts. |
| **CLI headless** (`lilka run`, `chat`, `serve`, `doctor`) | `0` | Devs sêniores e quem roda CI/automação não sabem que existe CLI. |
| **Code Mode** (`execute_tools({ code_mode: true })`) | `0` | O site descreve tool calling básico antigo em vez de composição em TypeScript. |
| **A2UI** (respostas com UI interativa) | `0` | Diferencial forte de experiência de chat invisível. |
| **Sub-Lines**, branches paralelas e `human_gate` | `0` | Só cita fluxo linear simples de 4 stations, omitindo o poder real de Lines 2.0. |
| **Vault Providers** (1Password CLI + Touch ID → `.agents/.env`) | `0` | Ignora como times gerenciam segredos de verdade sem vazar no Git. |
| **Multi-provedor (47), OAuth multi-conta e `Lilka Free`** | `0` | Deixa de mostrar flexibilidade de custo, pool gratuito e assinaturas existentes. |
| **Usage & Subscriptions** (tokens, custo, cotas ao vivo) | `0` | Mata o argumento de controle econômico e visibilidade de gasto. |
| **Marketplace** (Lines, Skills, Hooks, Temas Open VSX) | `0` | Não comunica extensibilidade nem comunidade. |
| **Triggers** (cron/file/idle) e **Improvements / Evals** | `0` | Não mostra operação contínua nem evolução do harness. |
| **Ambient Desktop (macOS)**: Transcribe, Annotate, Meetings, Handoff | `0` | 4 recursos nativos Rust/Swift inteiros ausentes do site. |
| **Memória nativa** (`USER` vs `PROJECT` + `lilka-hooks` v2) | `1` (solta) | Reduz arquitetura inteira de memória a uma palavra em uma lista. |
| **ACP** (Cursor, Claude Code, Codex, Kiro, OpenCode, Gemini CLI) | `1` (no CTA final) | Um dos ganchos mais fortes para o ICP (trazer o agente que já paga) fica escondido no rodapé. |

### 4.3 Inconsistências factuais e técnicas no copy atual
1. **`call_tool` não existe no runtime atual:** aparece 5× em `landing.pt.ts` (e travado por [LandingPage.dom.test.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/test/unit/client/website/LandingPage.dom.test.tsx)). A implementação real em [discovery-runtime.definitions.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/tools/runtime/discovery-runtime.definitions.ts) expõe `list_tools`, `search_tools` e `execute_tools` (com `code_mode: true`).
2. **Versão inflada no rodapé:** `landing.pt.ts` mostra `v1.0`, enquanto [package.json](file:///Users/caleul/Documents/Work/Projects/lilka/package.json) declara `0.2.0` e [README.md](file:///Users/caleul/Documents/Work/Projects/lilka/README.md) + [SecurityPage.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/SecurityPage.tsx) tratam o software como *developer preview*.
3. **Três versões conflitantes da mesma Line:**
   - `#lines`: `01 Investigação → 02 Planejamento → 03 Execução → 04 Revisão` com loop `04 → 02`.
   - `#fluxos-lines`: `01 Planejamento → 02 Implementação → 03 Validação → 04 Revisão` com loop `04 → 01`.
   - Screenshot do Hero (`lilka-lines-current.png`): `01 Evidence → 02 Plan → 03 Build → 04 Review → 05 Commit`, cuja descrição promete *"Review routes back to Plan"*, mas a rota exibida na própria tela é `↩ Build`.

### 4.4 Defeitos visuais nos 4 screenshots reais atuais
Inspeção direta das imagens em `src/client/website/public/images/`:
- **[lilka-lines-current.png](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/public/images/lilka-lines-current.png) (Hero):** cerca de 40% da área à esquerda é um chat vazio (`Builder · New thread in harness-engineer`), desperdiçando o maior espaço visual da página.
- **[lilka-git-diff-current.png](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/public/images/lilka-git-diff-current.png):** metade esquerda vazia com um erro vermelho **`Session unavailable`** (`Cursor`) visível no canto inferior esquerdo.
- **[lilka-workflow-current.png](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/public/images/lilka-workflow-current.png):** 7 seções da sidebar do Harness (`Memories`, `Commands`, `Secrets`, `Triggers`, `Recordings`, `Improvements`, `Browser`) exibem contador `0`, transmitindo sensação de app vazio e listando recursos que o texto do site não explica.
- **[lilka-hooks-current.png](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/public/images/lilka-hooks-current.png):** mistura descrições em inglês e português na mesma tabela e corta o código TypeScript na borda direita do inspetor.
- **[LandingBrand.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/components/LandingBrand.tsx):** ainda usa SVG mock manual da marca (em paralelo há uma frente buscando os assets vetoriais `.ai` reais).

### 4.5 Falta de coesão entre páginas e idiomas
- `/` (`/lilka`) e `/papers` estão em `pt-BR`; `/company`, `/security`, `/privacy`, `/retention`, `/terms`, `/contribute` e `/contributors` estão em `en`.
- `/company` ainda usa o header antigo e descreve a Lilka Tech como empresa que constrói *"custom applications with integrated AI lines"*, desconectado da proposta de produto de `/`.
- `/papers` contém a argumentação intelectual mais forte do projeto (transformar processo em regra, 3 Ps, remoção de atrito), mas a landing não conecta nem resume essas teses.

### 4.6 Tom, ritmo e sensação de "texto jogado"
- Mistura jargão interno de UI no Hero (*"gerenciador visual flat"*) com alusões não explicadas (*"processos kafkianos"*, sem apresentar a tese do Processo Kafka).
- Quase toda seção segue o mesmo molde abstrato (tag + título + 2 parágrafos conceituais + grade de cards), sem contar uma jornada real de quem abre o app e trabalha num repositório.
- A aba *Edição de Vídeo Agêntica* surge abruptamente sem explicar antes que Lines são agnósticas de domínio e que os agentes do Lilka têm slots multimodais nativos (`image`, `audio`, `video`, `transcription`).

---

## 5. Inventário Completo do Produto Real (7 Domínios Verificados)

| # | Domínio | O que o Lilka realmente faz hoje | Evidência principal no código |
| --- | --- | --- | --- |
| 1 | **Workspace Diário (Desktop + CLI)** | Home global `Lil K-agent` (`delegate_to_project`), Projects Hub & Switcher, conversas com streaming, reasoning, diffs, checklists, **A2UI** interativa, compaction e status `settled`; **Side Chats & Subagents** (System 2 + System 1 / `spawn_subagent_team`); Explorer + Monaco Editor (PDF/DOCX/PPTX/XLSX); Git Diff nativo; Terminais PTY (`xterm.js`); **Work Browser por projeto** (sessão isolada, WebMCP `navigator.modelContext`, snapshot/ref, autofill via cofre); **CLI** (`run`, `chat`, `serve`, `meetings`, `import-memory`, `projects`, `agents`, `lines`, `models`, `providers`, `skills`, `mcps`, `acps`, `doctor`). | [src/cli/main.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/cli/main.ts), [src/client/lilka/features/projects/views/](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/projects/views), [A2uiPartHost.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/chat/components/A2uiPart/A2uiPartHost.tsx), [screenshots/lilka-audit/README.md](file:///Users/caleul/Documents/Work/Projects/lilka/screenshots/lilka-audit/README.md) |
| 2 | **Lines 2.0 & Orquestração** | Lines & Stations isoladas, `send_task` estruturado (`observations`, `artifacts`, `verification`, `walkthrough`), branches paralelas com convergência, **Sub-Lines**, **`quality_gate`** (veredito JSON + `preCheck` + `maxRetries` fail-closed), **`human_gate`** (pausa durável preservando worktree, notificação no Inbox e retomada UI/CLI), comentários duráveis (`post_task_comment`), `<line_context>`, execução em worktrees Git isolados e template `delivery-and-verify`. | [lilka-agent-agency-architect/skill.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/skills/lilka-agent-agency-architect/skill.md), [line-human-gate-station/findings.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/line-human-gate-station/findings.md), [lilka-harness-xray/findings.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/lilka-harness-xray/findings.md) |
| 3 | **Harness Portável (`UI = Arquivo`)** | 16 seções em 4 grupos (`Orchestration`: Agents, Lines, Tasks, Conversations; `Context & Memory`: Memories, Knowledge, Commands; `Extensions`: Skills, Hooks, Tools; `Operations`: Secrets, Triggers, Recordings, Improvements, Browser + General), sync bidirecional disco ↔ SQLite, precedência `Subprojeto > Projeto > Usuário`, revisão em PR via Git, **Vault Providers** agnósticos (1Password CLI + Touch ID sincronizando `.agents/secrets.yaml` → `.agents/.env` `0600` sem segredos no Git nem no prompt). | [harness.types.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/projects/harness/harness.types.ts), [HarnessLayout.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/projects/harness/HarnessLayout.tsx), [vault-providers-and-browser-autofill/plan.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/vault-providers-and-browser-autofill/plan.md) |
| 4 | **Tools, Code Mode, Skills, MCPs & Hooks TS** | Descoberta progressiva (`list_tools`, `search_tools`, `execute_tools`) + **Code Mode** (`code_mode: true` encadeando `await tools.<name>()` em Bun efêmero), tools in-process rápidas (`filesystem`, `shell`, `git`, `ast_edit`), scripts de skills via `tool.yaml`, MCPs (stdio/HTTP), plugins, **Hook Packs TypeScript** (`session_start`, `user_message_before`, `tool_calling_before/after`, `context_history_prune` não-destrutivo com proteção de KV-cache, `context_compression_after`, `agent_message_after`, `session_end`, `session_reset`) e `ToolLoopGuard` v2. | [TOOLS.md](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/TOOLS.md), [discovery-runtime.definitions.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/tools/outbound/tools/runtime/discovery-runtime.definitions.ts), [agent-model-slots-and-s1-hooks/findings.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/agent-model-slots-and-s1-hooks/findings.md), [lilka-harness-v2-deep-dive/findings.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/lilka-harness-v2-deep-dive/findings.md) |
| 5 | **Memória Nativa & Knowledge Labs** | Memória isolada `USER` (`~/.agents/memories/`) vs `PROJECT` (`.agents/memories/`) em SQLite + Markdown + `lilka-hooks` v2; **Knowledge Labs** por projeto (Source → Chunk para texto, código, PDF, Office, OCR, repos Git, URLs e conectores) com busca híbrida **FTS5/BM25 + `sqlite-vec` KNN + Grafo de Entidades**, **Project Index** embutido, validação de citações contra allowlist e aprovação humana para notas e artefatos. | [KNOWLEDGE-LABS.md](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/knowledge-labs/KNOWLEDGE-LABS.md), [dotagents-memory-hooks-v2/findings.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/dotagents-memory-hooks-v2/findings.md) |
| 6 | **Modelos, Multi-Provedor, ACP & Custos** | 47 provedores pré-configurados (OpenAI, Anthropic, Google, Azure, Bedrock, Vertex, OpenRouter, Groq, Cerebras, locais Ollama/LM Studio/Whisper/ONNX + pool **Lilka Free**); **10 slots de capacidade por agente** (`support`, `decisions`, `embeddings`, `transcription`, `image`, `vision`, `audio`, `audioInput`, `video`, `videoInput` com auto-exposição de toolsets de mídia e cascata `Hook/Tool > Agent > Console`); **ACP Multi-Instância** (Cursor, Claude Code, Codex, Kiro, OpenCode, Gemini CLI, Copilot CLI); **OAuth multi-conta** (ChatGPT, GitHub Copilot); política configurável de `429`; delegação cross-harness (`@agente` / `@harness>modelo`); painel **Usage & Subscriptions** com tokens, custos e cotas ao vivo. | [providers.config.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/providers/outbound/seed/providers.config.ts), [multi-account-harness-orchestration/findings.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/multi-account-harness-orchestration/findings.md), [agent-model-slots-and-s1-hooks/findings.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/agent-model-slots-and-s1-hooks/findings.md) |
| 7 | **Ambient Desktop (macOS), Automação & Ecossistema** | Módulo nativo Rust + Swift (`lilka-ambient-native`): **Transcribe** (ditado + limpeza 3-estágios), **Annotate** (captura visual anotada com `contact-sheet`), **Meetings** (gravação dual-track CoreAudio + transcrição + notas) e **Handoff** (controle ao vivo por voz/texto via MCP `open-computer-use`, kill-switch humano `<20ms` e motor composicional `live`); **Triggers** (cron/file/idle/completion/`recording_complete`); **Improvements / Evals** com aprovação; **Marketplace** (Lines, Skills, Hooks, Temas/Ícones Open VSX) e sistema de **Appearance**. | [desktop-capture-voice-meetings/findings.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/desktop-capture-voice-meetings/findings.md), [desktop-live-computer-control/findings.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/desktop-live-computer-control/findings.md), [MarketView/](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/lilka/features/console/views/MarketView) |

---

## 6. Restrições Técnicas e Guardrails para a Futura Reescrita

1. **Testes DOM travados no copy atual:** [LandingPage.dom.test.tsx](file:///Users/caleul/Documents/Work/Projects/lilka/test/unit/client/website/LandingPage.dom.test.tsx) afirma exatamente `landingSectionOrder`, `call_tool`, `Retorno para ajuste`, 5 `.lk-feature-row`, 4 imagens e 2 tabs. Na reescrita, essas assertivas estruturais serão atualizadas, preservando os guardrails permanentes (1 `<h1>`, acessibilidade, `prefers-reduced-motion`, sem `—`/`–`, sem `Agências`/`Katec`, integridade de mídia e SEO).
2. **Checks de bundle e legado de tours:** [check-bundle.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/check-bundle.mjs) e `tours/check.mjs` validam título SEO literal, lista fixa de PNGs/WebPs e os 4 tours não renderizados. Precisarão acompanhar a nova estrutura (ou aposentar os tours órfãos se decidirmos removê-los).
3. **Suporte bilíngue em `/papers` (Backend + Frontend):** [paper.entity.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/domain/entities/paper.entity.ts) atualmente tem `@Index(['slug'], { unique: true })` sem coluna de idioma ou tradução; [papers.controller.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/inbound/controllers/papers.controller.ts) não recebe `locale`; [initial-papers.data.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/server/api/papers/outbound/seed/initial-papers.data.ts) só semeia em `pt-BR`; e [papers-api.ts](file:///Users/caleul/Documents/Work/Projects/lilka/src/client/website/lib/papers-api.ts) formata datas e mensagens de erro em `pt-BR` hardcoded. Para servir `/papers` (`EN`) e `/pt/papers` (`PT-BR`), será necessário evoluir a entidade/migration Postgres (`api_paper`), o seed, o controller REST e o cliente web.
4. **Remoção de legado confirmada:** o plano deverá remover `public/assets/tours/`, `copy/run-ledger.generated.ts`, scripts de tours órfãos, o `landing.css` redundante (`923` linhas) e os shells de header/footer divergentes, atualizando `package.json`, `check-bundle.mjs` e os testes correspondentes.
5. **Seed e captura de screenshots reais:** [seed.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/demo/seed.mjs) e [capture.mjs](file:///Users/caleul/Documents/Work/Projects/lilka/src/infrastructure/repo/scripts/website/screenshots/capture.mjs) já funcionam contra a instância demo `harness-engineer`. Na execução, valerá enriquecer o seed para gerar telas realmente povoadas (sem chat vazio, sem `Session unavailable`, sem contadores zerados e com idioma uniforme).
6. **Coexistência com frentes paralelas:**
   - Há trabalho em andamento para substituir o SVG mock de marca pelos assets vetoriais `.ai` reais (`LandingBrand.tsx`, `icon.png`, `logo.png`).
   - Os benchmarks de Paper 1 seguem com veredito `PARTIALLY_PROVEN` em [pareto-thesis-report.md](file:///Users/caleul/Documents/Work/Projects/lilka/.agents/work/lilka-robustness-plan/pareto-thesis-report.md); não usar números como prova definitiva na LP.

---

## 7. Direcionamento Fechado com o Usuário (Base para o `plan.md`)

### 7.1 Hierarquia de Foco e Camadas Progressivas
1. **Foco principal (Hero / Dobra 1):** **Transparência total, sem mágica** — todo o harness visível, auditável e editável (`UI = Arquivo`).
2. **Segundo pilar principal:** **Processo como regra** (`Lines`, `Stations`, `send_task`, gates) para **substituir chat solto de agentes e matar o AI slop**.
3. **Terceiro pilar principal:** **Harness compartilhado e estrutura clara** (`.agents/` e `~/.agents/` no Git), **sem dependência de agente X ou Y** (agnóstico de modelo, provedor, OAuth, ACP ou local).
4. **Camadas progressivas abaixo (importantes, mas não foco):** reveladas em uma **seção interativa com abas enxutas** (*Workspace & CLI*, *Memory & Knowledge*, *Models, ACP & Costs*, *macOS Ambient Extras*), com 1 visual real e copy curto por camada — cobrindo Knowledge Labs, Work Browser, CLI, A2UI, Sub-Lines / paralelismo / `human_gate`, Memória nativa, Code Mode, Vault/1Password, Usage & Subscriptions, Marketplace, Triggers/Improvements e os extras desktop macOS (**Transcribe, Annotate, Meetings, Handoff**, marcados explicitamente como extras importantes, não principais).

### 7.2 Escopo de Páginas, Idioma e SEO
- **Escopo total:** todo o site passa pela reescrita e unificação visual v1.
- **Idioma prioritário e rotas bilíngues:** **Inglês (`EN`)** na raiz (`/`, `/company`, `/security`, `/papers`, `/papers/:slug`, `/contributors`) com opção em **Português (`PT-BR`)** via prefixo **`/pt/...`** (`/pt`, `/pt/company`, `/pt/security`, `/pt/papers`, `/pt/papers/:slug`, `/pt/contributors`), switcher no header, tags `hreflang` e SEO indexável nos dois idiomas.
- **Páginas legais e CLA (`/privacy`, `/retention`, `/terms`, `/contribute`, `/cla`):** mantidas apenas em **`EN`** (versão oficial prevalecente), migradas para o shell visual flat v1 unificado.
- **`/company`:** página institucional enxuta da **Lilka Tech** alinhada ao produto (visual v1, sem pitch de consultoria/software sob medida); `/lilka` redireciona ou espelha `/`.
- **`/papers`:** ganha suporte bilíngue **`EN` + `PT-BR`** e ponte discreta na landing, mantendo `noindex, follow` (fora do `sitemap.xml`) até os benchmarks fecharem.

### 7.3 Arco Narrativo, Exemplos e Tom de Voz
- **Fluxo progressivo sem redundância:** Hero (*Transparência sem mágica*) → Processo como regra (`Lines`/`Stations`/`send_task` vs chat solto e AI slop) → Exemplos reais de Lines → Harness compartilhado e agnóstico (`.agents/`, Hooks TS, permissões, sem lock-in de agente/provedor) → Camadas progressivas em abas (*Workspace & CLI*, *Memory & Knowledge*, *Models/ACP & Costs*, *macOS Ambient Extras*) → Ponte para Papers + Download honesto (*Developer Preview*).
- **Exemplos de Lines:** foco no ICP de engenharia com **2 fluxos reais** (*Feature Delivery com Quality/Human Gate* + *PR Review / Auditoria*), mencionando em 1 linha que Lines servem para qualquer domínio (removendo a aba deslocada de *Edição de Vídeo Agêntica*).
- **Tom e metáforas:** usar a essência da *Regra dos 90%* e do *Processo Kafka* em linguagem direta de engenharia (falha nos 10% finais, loops opacos, *AI slop*), sem depender desses termos literais no Hero.
- **Precisão técnica e estágio do produto:** substituir `call_tool` por `execute_tools` (com menção enxuta a Code Mode), rebaixar discovery (`search_tools` / `list_tools`) a detalhe auxiliar, assumir **Developer Preview** (`v0.2.0` / preview) no rodapé e download (removendo `v1.0`) e manter `0` afirmações prematuras de benchmark.

### 7.4 Limpeza de Legado e Atualização de Mídia
- Apagar legado e código redundante (`public/assets/tours/`, `copy/run-ledger.generated.ts`, scripts de tours órfãos, `landing.css` duplicado, headers/footers divergentes).
- Atualizar `demo/seed.mjs` e `capture.mjs` para gerar prints reais 2× povoados, sem chat vazio, sem erro `Session unavailable`, sem contadores zerados e em idioma uniforme.

### 7.5 Pendências dos Google Docs
- Confirmado pelo usuário que a metade truncada dos dois Google Docs não traz diretrizes adicionais a incorporar antes do `plan.md`.
