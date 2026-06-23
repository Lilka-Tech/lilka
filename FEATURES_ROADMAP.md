# Features Roadmap — Análise de Escopo

## Features Candidatas à Remoção

### 1. Scout (Cowork AI Classification)

**O que é:** Sistema que roda em background classificando arquivos com LLM, sugere reorganização, detecta duplicatas, e oferece "smart folder views".

**Por que remover:**
- Complexidade alta (scheduler em background, provider dedicado, env vars exclusivas) para valor questionável
- Devs já têm organização própria — o que eles precisam é navegar e operar nos arquivos, não que a AI reorganize por eles
- O Cowork como file manager pode continuar existindo sem a camada AI de classificação
- Consome tokens do usuário em background sem ação explícita
- O .gitignore + tree view + search já resolvem 90% da necessidade de organização

**Impacto da remoção:** Manter a feature Cowork como file manager simples (sem Scout), removendo:
- `SCOUT_*` env vars e scheduler
- Lógica de classificação AI em background
- Smart folders / duplicate detection
- A view de Cowork fica como explorador de arquivos + operações básicas

---

### 2. Mobile

**O que é:** Interface responsiva mobile para acessar o workspace pelo celular.

**Por que remover:**
- O produto é declaradamente "desktop-class" — é um IDE/workspace denso
- Ninguém configura pipelines multi-agente ou edita código no celular
- O custo de manter responsividade real para todas as features é alto
- Chat mobile pode ter valor, mas manter a feature inteira é desproporcional ao uso

**Alternativa:** Se mobile for necessário no futuro, considerar um app separado focado apenas em chat + monitoramento de execuções (read-only para o resto).

---

### 3. Improvements (AI-driven suggestions)

**O que é:** Subsistema complexo com signals, proposals, revisions, e policies que avalia tasks completadas e sugere melhorias automaticamente.

**Por que questionar:**
- É um sistema autônomo que gera sugestões sem o usuário pedir
- Pode ser substituído por um agente dedicado que o usuário invoca quando quiser (via chat)
- Adiciona 5+ entities, vários use-cases, e integração no lifecycle de tasks
- O usuário pode configurar um agente com prompt de "revisor" que faz o mesmo trabalho sob demanda

**Decisão:** Questionar se vale a complexidade. Se o diferencial do produto é orquestração explícita e inspectable, um sistema que roda "por conta" pode ir contra a filosofia.

---

### 4. Triggers (Cron/Watcher automations)

**O que é:** Automações agendadas (cron) e watchers que disparam tasks/agencies automaticamente.

**Por que questionar:**
- Adiciona scheduler + filesystem watcher integration
- Pode ser substituído por MCPs ou scripts externos que chamam a API
- Porém: se agencies são o core do produto, ter triggers nativos faz sentido para "self-operating workflows"

**Decisão:** Manter se agencies/automation for diferencial. Remover se o foco for workspace manual (dev-in-the-loop).

---

## Features que Fazem Sentido Adicionar

### 1. Prompt Library & Versioning

**O que seria:** Um módulo para criar, versionar, testar e iterar prompts independentemente dos agentes. O dev escreve prompts, testa com diferentes inputs, compara resultados, e depois aplica no agente.

**Por que faz sentido:**
- Prompts são o asset mais importante de quem trabalha com AI e não existe um lugar dedicado para gerenciá-los
- Atualmente o prompt está acoplado ao agente — se você quer testar uma variação, precisa editar o agente
- Um versionamento de prompts permite A/B testing, rollback, e refinamento iterativo
- É o "code" dos agentes — deveria ter o mesmo cuidado que source code

**Complexidade:** Média. Entity de prompt com versões, UI de edição com diff, playground para testar.

---

### 2. Agent Playground (Side-by-Side Testing)

**O que seria:** Uma interface onde o dev envia o mesmo input para 2-3 agentes (ou o mesmo agente com modelos diferentes) e compara os outputs lado a lado. Métricas de latência, tokens, e qualidade.

**Por que faz sentido:**
- Escolher o modelo certo é uma decisão constante — o dev precisa comparar
- Sem isso, o dev testa manualmente em conversas separadas e perde contexto
- É a feature que todo dev que trabalha com LLMs quer e não encontra em IDEs tradicionais
- Combina naturalmente com o sistema de agents/models que já existe

**Complexidade:** Média. UI de painel split, execução paralela, formatação de diff de outputs.

---

### 3. Context / Knowledge Base Management

**O que seria:** Um sistema para indexar documentos, código, e dados persistentes que agentes podem consultar via RAG (Retrieval Augmented Generation). O dev faz upload de docs, aponta para diretórios, ou cola texto — e os agentes passam a ter esse conhecimento disponível.

**Por que faz sentido:**
- Memories guardam contexto de conversas, mas não documentos/knowledge arbitrário
- Todo projeto real tem docs, specs, runbooks que os agentes precisam conhecer
- É o diferencial entre "AI genérica" e "AI que conhece meu projeto"
- Integraria naturalmente com MCPs para buscar knowledge em fontes externas
- A competição (Cursor, Windsurf) já oferece isso — é table stakes

**Complexidade:** Alta. Precisa de embedding, storage vetorial, indexação, e retrieval no pipeline do agent.

---

### 4. Run Cost Estimation & Budget Controls

**O que seria:** Antes de executar uma agency task, mostrar estimativa de custo (baseada em modelo, steps, e tokens estimados). Permitir definir limites de gasto por agente, por agency, ou por período.

**Por que faz sentido:**
- Agencies multi-step podem gastar muito sem o dev perceber
- Para uso comercial/team, controle de custos é essencial
- Dá confiança para o dev executar agencies complexas sem medo de "bill shock"
- Stripe já está integrado — pode expandir para metering real

**Complexidade:** Média. Precisa de estimativa de tokens por step, preços por modelo, e UI de budget.

---

### 5. Execution Replay & Debug

**O que seria:** Quando uma task/agency falha ou produz resultado ruim, poder re-executar cada step individualmente, inspecionar o contexto exato que o LLM recebeu (system prompt + messages + tools disponíveis), e entender por que tomou aquela decisão.

**Por que faz sentido:**
- A filosofia do produto é "AI behavior as inspectable work"
- Hoje se pode ver input/output de steps, mas não o contexto completo enviado ao modelo
- Debug de agents é o maior pain point — saber exatamente o que o modelo "viu"
- Permite refinamento iterativo: "ah, ele falhou porque não tinha tool X disponível"

**Complexidade:** Média. Persistir o request completo enviado ao LLM, UI de inspeção.

---

### 6. Agent Templates / Starter Kits

**O que seria:** Agentes pré-configurados para tarefas comuns: "Code Reviewer", "PR Writer", "Test Generator", "Documentation Writer", "Refactor Assistant". O usuário instala do marketplace ou cria a partir de templates.

**Por que faz sentido:**
- Reduz time-to-value — o dev não precisa configurar tudo do zero
- O marketplace existe mas pode ser enriquecido com templates oficiais
- Incentiva boas práticas na configuração de agentes
- Cria um ecossistema (community templates)

**Complexidade:** Baixa. São presets de configuração de agente (prompt + tools + model) com import/export.

---

### 7. Workspace Sync (Multi-device)

**O que seria:** Sincronizar configuração do workspace (agents, agencies, providers, themes, skills) entre máquinas do mesmo usuário. Hoje o SQLite é local — se o dev usa 2 máquinas, precisa reconfigurar tudo.

**Por que faz sentido:**
- Devs usam desktop + laptop
- A Remote API já existe — pode servir como backend de sync
- Diferencial versus ferramentas que são puramente local (Cursor)
- Projects já tem um `project-sync-notifier` — a infra parece parcialmente pronta

**Complexidade:** Alta. Conflict resolution, sync protocol, partial sync.

---

### 8. Structured Output Validation

**O que seria:** Permitir definir schemas (JSON Schema, Zod) para outputs esperados de agentes/steps. Se o output não conformar, retry automático ou flag para o dev.

**Por que faz sentido:**
- Agencies que produzem dados estruturados (JSON, code, configs) precisam de garantia de formato
- Hoje o dev precisa verificar manualmente se o output está correto
- Reduz taxa de falha em pipelines automatizados
- Zod já está no stack — é natural

**Complexidade:** Baixa-Média. Schema definition por step, validação no pipeline de execução.

---

9: UI para Recordings

- onde o usuário pode ver os recordings atrelados ao projeto
- pode também enviar para análise especifica de um agente (podemos criar um agente feito para analisar a gravação e criar um resumo utilizável para o usuário e outros agentes, podendo criar esse resumo e por exemplo acionar um agente que cria tasks via mcp)

---

## Priorização Sugerida

| Prioridade | Feature | Impacto | Esforço |
|---|---|---|---|
| P0 | Context / Knowledge Base | Alto — table stakes | Alto |
| P1 | Agent Playground | Alto — decisão de modelo | Médio |
| P1 | Execution Replay & Debug | Alto — filosofia do produto | Médio |
| P2 | Run Cost Estimation | Médio — confiança para executar | Médio |
| P2 | Prompt Library & Versioning | Médio — gestão de assets | Médio |
| P2 | Structured Output Validation | Médio — reliability | Baixo |
| P3 | Agent Templates / Starter Kits | Médio — onboarding | Baixo |
| P3 | Workspace Sync | Médio — multi-device | Alto |
