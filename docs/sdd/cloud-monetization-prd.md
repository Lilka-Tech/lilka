# PRD — Lilka Cloud, Webhooks e Marketplace Pago

Status: discovery inicial
Data: 2026-08-27
Responsável: Lilka
Decisão proposta: validar primeiro execução cloud paga por webhook; habilitar vendas de pacotes em uma segunda trilha sobre a fundação de entitlements já existente.

Backlog de implementação: [mapa de épicos](./epics/README.md) e [índice de cards](./cards/README.md).

## 1. Resumo executivo

O Lilka pode monetizar duas capacidades complementares:

1. **Lilka Cloud** — contas pagas executam agentes e agências do Lilka em infraestrutura gerenciada, por chamada manual, API ou webhook.
2. **Marketplace pago** — criadores vendem agentes, agências e skills; o Lilka concede a licença ao comprador e retém uma comissão por venda.

O primeiro produto vendável recomendado é um plano mensal com execuções cloud incluídas e excedente medido. Webhooks são uma capacidade exclusiva de planos pagos. O primeiro caso de uso é “evento externo entra, agência investiga, resultado estruturado sai”, como um monitor do Datadog que dispara uma agência de incidente.

O MVP não deve prometer um desktop Lilka completo hospedado. Deve executar apenas pacotes publicados e versionados, sem workspace local implícito, em sandbox efêmero, com limites rígidos de duração, CPU, memória, rede, ferramentas, segredos e custo.

O marketplace pago deve reutilizar a publicação imutável e os entitlements existentes, adicionando checkout, pedidos, ledger financeiro, conta de vendedor e payout. Assinatura cloud e compra de pacote são direitos diferentes e não devem ser confundidos.

## 2. Problema e oportunidade

Hoje, o valor do Lilka depende majoritariamente de o usuário manter o aplicativo e o computador disponíveis. Isso limita automações contínuas, integrações máquina-a-máquina e cobrança recorrente.

Também já existe uma experiência de marketplace e publicação, mas um pacote com `price > 0` apenas exige um entitlement: ainda não há fluxo de compra que crie esse direito. Há, portanto, fundação técnica para catálogo pago sem a operação financeira correspondente.

As oportunidades são:

- receita recorrente por acesso à execução gerenciada;
- receita variável por consumo acima da franquia;
- receita transacional por comissão de marketplace;
- maior retenção por automações permanentes e integrações;
- efeito de rede entre criadores de pacotes e consumidores.

## 3. Evidência no produto atual

### 3.1 O que já existe

- API remota NestJS separada do runtime local, com autenticação, usuários, projetos e catálogo.
- Publicação de agentes/agências e skills com `publisherId`, preço, moeda, status, versão e artefato imutável.
- Entitlements por `ref + userId`; o dono recebe entitlement na publicação.
- Download de pacote pago bloqueado quando o usuário não é dono e não possui entitlement.
- Importação de pacote do marketplace pelo app local.
- Runtime de tarefas/agências com lease, heartbeat, recuperação, cancelamento, timeout, progresso ao vivo, traces, tokens e custo em USD.
- Isolamento local de alterações com worktrees e limites de workspace.
- Variáveis de Stripe já previstas no adaptador de ambiente, embora nenhum módulo de billing esteja ligado à API atual.
- Deploy atual da API como um único serviço, adequado ao control plane e ao catálogo, mas não à execução arbitrária multi-tenant.

### 3.2 Lacunas relevantes

- não há assinatura, customer Stripe, plano, estado de cobrança ou entitlement de produto cloud;
- não há checkout de pacote, pedido, reembolso, comissão, conta conectada ou payout;
- não há endpoint público de execução nem credenciais de API;
- não há registro, assinatura, rotação ou entrega de webhook;
- não há fila e worker cloud desacoplados da API;
- o runtime usa SQLite e recursos/processos locais; não pode ser simplesmente exposto como multi-tenant;
- referências a paths, projetos locais, OAuth local e ACP precisam de política explícita na nuvem;
- preço do catálogo é inteiro sem semântica declarada de unidade; deve ser formalizado como minor units;
- entitlement atual não registra compra, quantidade, validade, reembolso ou licença revogada.

## 4. Usuários e jobs to be done

### Operador de automação

“Quando uma ferramenta externa detectar um evento, quero disparar uma agência confiável e receber um resultado sem manter meu Mac ligado.”

Exemplos: incidente do Datadog, nova issue, alerta de segurança, lead recebido, documento enviado.

### Time pequeno

“Quero compartilhar automações, segredos e limites de uso com meu time, acompanhar execuções e controlar gasto.”

### Criador de pacote

“Quero publicar uma solução pronta, definir preço e receber por vendas sem construir billing e distribuição.”

### Comprador de pacote

“Quero avaliar, comprar, instalar e executar um pacote com clareza sobre permissões, versão e suporte.”

## 5. Proposta de valor

### Lilka Cloud

- agente/agência sempre disponível;
- endpoint estável por automação;
- execução isolada e auditável;
- logs, status, custo, retries e resultado em um só lugar;
- modelo híbrido: usar a chave de modelo do cliente ou créditos gerenciados pelo Lilka no futuro.

### Marketplace pago

- distribuição versionada e licenciamento;
- checkout e entrega automática;
- reputação e descoberta;
- comissão apenas quando o criador vende;
- possibilidade de “comprar e rodar na nuvem” sem instalação local.

## 6. Princípios de produto

1. **Pagar concede capacidade, não confiança ilimitada.** Toda execução continua sujeita a políticas e limites.
2. **Versões são imutáveis.** Uma execução aponta para uma versão exata do pacote.
3. **Control plane e execution plane são separados.** API, billing e catálogo não executam código do usuário.
4. **Segredos nunca fazem parte do pacote ou payload.** São referências injetadas apenas em runtime.
5. **O evento recebido é dado não confiável.** Ele não altera prompt, tools ou políticas fora dos campos mapeados.
6. **Entitlements são explícitos.** Assinatura cloud, licença de pacote e papel de vendedor são direitos independentes.
7. **Uso é registrado antes de ser faturado.** O ledger interno é a fonte operacional; Stripe recebe eventos idempotentes derivados.
8. **BYOK primeiro.** No MVP, o cliente fornece credencial do provedor de IA; créditos de inferência do Lilka ficam para uma fase posterior.

## 7. Escopo do MVP

### 7.1 Incluído

- login e assinatura mensal paga;
- um plano pago inicial, com franquia de execuções/minutos e limites claros;
- publicar uma versão cloud-compatible de agente ou agência;
- criar, desativar e rotacionar um endpoint de webhook;
- template de webhook genérico e preset do Datadog;
- autenticação por segredo no endpoint e verificação opcional de assinatura do provedor;
- mapeamento de campos do evento para a entrada da execução;
- execução assíncrona em sandbox efêmero;
- status, logs sanitizados, duração, tokens, custo estimado e resultado final;
- retries técnicos limitados e chave de idempotência;
- callback de resultado assinado e consulta por API;
- limites de concorrência, duração e consumo;
- kill switch operacional por conta, endpoint, pacote e versão;
- publicação gratuita continua funcionando;
- compra avulsa de um pacote pago, entitlement após pagamento confirmado e comissão da plataforma;
- onboarding mínimo do vendedor e visão de vendas/saldo.

### 7.2 Fora do MVP

- hospedar toda a interface desktop remotamente;
- execução cloud com acesso transparente ao filesystem do Mac;
- workspaces Git persistentes de longa duração;
- cron/scheduler próprio; o foco inicial é webhook/API;
- agentes ACP arbitrários instalados pelo usuário;
- marketplace de serviços humanos;
- múltiplos itens/vendedores no mesmo carrinho;
- assinaturas definidas por criadores para seus pacotes;
- revenda de tokens de LLM ou seleção de modelo subsidiado pelo Lilka;
- execução de pacotes não publicados ou com código mutável por URL;
- suporte irrestrito a binários/scripts nativos.

## 8. Experiência principal

### 8.1 Criar automação cloud

1. Usuário assina o plano.
2. Seleciona agente/agência e publica uma versão executável na nuvem.
3. O Lilka analisa compatibilidade e mostra capacidades exigidas: rede, conectores, filesystem temporário, secrets e comandos.
4. Usuário cria um webhook, escolhe preset ou schema genérico e mapeia o payload para a missão.
5. O Lilka exibe URL e segredo apenas no momento da criação/rotação.
6. Usuário envia um evento de teste.
7. A tela mostra recebimento, validação, fila, execução e resultado.
8. Em produção, eventos repetidos com a mesma chave idempotente retornam a execução original.

### 8.2 Datadog dispara agência

1. Datadog envia evento para o ingress público.
2. Ingress identifica o endpoint, verifica assinatura/segredo, tamanho e rate limit.
3. O payload bruto é armazenado com retenção curta e criptografia; secrets conhecidos são mascarados.
4. O mapper produz uma entrada canônica, por exemplo: título, alerta, serviço, ambiente, prioridade e links.
5. O control plane valida assinatura, quota, versão publicada e política de capacidades.
6. Uma execução é criada e enfileirada.
7. Um worker abre sandbox efêmero, injeta somente os secrets autorizados e executa a agência.
8. Resultado e telemetria são persistidos; o sandbox é destruído.
9. O Lilka envia callback assinado ou deixa o resultado disponível para consulta.

### 8.3 Comprar pacote

1. Comprador abre uma versão publicada, permissões, preço, licença e changelog.
2. Checkout é criado para um único pacote e vendedor.
3. O pagamento confirmado por webhook cria `order`, `payment` e entitlement idempotente.
4. Comprador pode instalar localmente ou executar na nuvem se também tiver assinatura cloud.
5. Comissão, taxas, valor líquido e obrigação de payout entram no ledger.
6. Reembolso revoga novas instalações/execuções, preservando o histórico de auditoria.

## 9. Modelo comercial proposto

### 9.1 Cloud

Começar simples:

- **Free:** app local e marketplace gratuito; sem webhooks e sem execução cloud.
- **Pro:** mensalidade, webhooks, uma franquia de execução e baixa concorrência.
- **Team (posterior):** membros, limites compartilhados, RBAC, mais concorrência e retenção.

Recomendação de métrica para MVP: **minutos de execução ponderados por classe de recurso**, com tokens/custo de modelo exibidos separadamente. Contar apenas “runs” incentiva tarefas longas; cobrar tokens apenas não cobre CPU, memória e ferramentas. O produto pode comunicar uma franquia simples enquanto o ledger mede `compute_ms`, `memory_mib_ms`, tokens e egress para permitir ajuste futuro.

Pricing inicial é hipótese, não decisão. Fazer entrevistas e smoke test de landing/checkout antes de fixar valores. Uma hipótese testável é plano Pro entre US$ 19 e US$ 39/mês com franquia e hard cap configurável.

### 9.2 Marketplace

Hipótese inicial: comissão percentual sobre o preço do pacote, com mínimo que cubra processamento. A taxa deve ser calculada sobre o valor bruto e apresentada ao vendedor antes de publicar.

Não assumir que “10%” é sustentável antes de simular:

- taxa do processador;
- Connect/onboarding/payout;
- impostos e responsabilidade de marketplace;
- reembolsos e chargebacks;
- suporte e fraude;
- conversão cambial.

Recomendação operacional: Stripe Connect com uma conta conectada por vendedor e um fluxo de uma venda/um vendedor. A escolha entre direct charge e destination charge depende do país da plataforma, países dos vendedores, responsabilidade por disputes/refunds e tratamento tributário; precisa de validação contábil/jurídica antes de produção.

## 10. Arquitetura proposta

```text
Datadog / GitHub / cliente
          |
          v
Webhook Ingress -----> Event Store (payload cifrado, TTL)
          |
          v
Control Plane API ---- Auth / Subscription / Entitlements / Quotas
          |                         |
          v                         v
      Job Queue                Stripe + webhooks
          |
          v
Execution Orchestrator
          |
          v
Isolated Sandbox ---- secrets broker / controlled egress / temp workspace
          |
          v
Run ledger + logs + artifacts ---- signed callback / Lilka UI
```

### 10.1 Control plane

Evoluir a API remota existente para ser a autoridade de identidade, catálogo, billing, endpoints, jobs e metering. PostgreSQL permanece como store transacional. Adicionar fila durável e object storage para payloads/artefatos maiores.

### 10.2 Execution plane

Extrair uma interface `CloudExecutionBackend` do runtime atual. O backend recebe uma especificação fechada:

- tenant e user;
- artifact/version digest;
- agent/agency snapshot;
- entrada canônica;
- capacidades autorizadas;
- referências de secrets;
- limites de recurso e tempo;
- idempotency key e correlation ids.

O worker não recebe credenciais do control plane além de tokens de curta duração e escopo mínimo.

Para o primeiro spike, avaliar um provedor de sandbox gerenciado em vez de executar código não confiável no host da API. Modal Sandboxes já oferece containers isolados, snapshots, controle de rede e API JavaScript; Cloudflare Sandbox oferece execução isolada e API TypeScript, mas está em preview e exige plano pago. A decisão deve ser feita por benchmark, não por preferência.

### 10.3 Compatibilidade de pacotes

Adicionar ao manifesto:

```json
{
  "runtime": {
    "cloudCompatible": true,
    "network": ["api.datadoghq.com", "api.github.com"],
    "secrets": ["DATADOG_API_KEY"],
    "filesystem": "ephemeral",
    "maxDurationSeconds": 300
  }
}
```

Publicação deve gerar digest do artefato, SBOM/dependency inventory quando aplicável e resultado da análise. O comprador e o operador veem as permissões antes de instalar/executar.

## 11. Modelo de domínio sugerido

### Billing e planos

- `billing_customer`: user/account ↔ Stripe customer.
- `subscription`: plano, status, período, cancelamento e provider ids.
- `plan_entitlement`: capacidades (`cloud_execution`, `webhook_endpoint`) e limites.
- `usage_event`: métrica, quantidade, dimensão, run, timestamp e chave idempotente.
- `usage_aggregate`: leitura rápida por conta/período.

### Automação e execução

- `cloud_deployment`: artifact/version digest, configuração e status.
- `webhook_endpoint`: deployment, secret hash, provider, schema, mapper e status.
- `webhook_delivery`: headers sanitizados, payload ref, validação e correlação.
- `cloud_run`: estado, tenant, deployment, trigger, limites, usage e resultado.
- `run_attempt`: provider sandbox id, lease, heartbeat, erro e timestamps.
- `secret_binding`: nome lógico ↔ secret vault ref; nunca o valor.

### Marketplace

- `seller_account`: usuário, connected account, onboarding e payout status.
- `listing_version`: ref, versão, digest, preço imutável e políticas.
- `order`: comprador, listing version, valores e estado.
- `payment`: provider ids, status e idempotência.
- `ledger_entry`: sale, platform fee, processor fee, refund, dispute e payout.
- ampliar `catalog_entitlement` com origem referenciável, estado, concessão/revogação e versão/licença.

## 12. APIs iniciais

### Webhooks e runs

- `POST /v1/cloud/deployments`
- `POST /v1/webhooks`
- `POST /v1/webhooks/:id/rotate-secret`
- `POST /hooks/:publicId`
- `POST /v1/cloud/runs`
- `GET /v1/cloud/runs/:id`
- `POST /v1/cloud/runs/:id/cancel`
- `GET /v1/cloud/usage`

O ingress responde `202 Accepted` após persistência durável, não após concluir a agência.

### Billing e marketplace

- `POST /v1/billing/subscription-checkout`
- `POST /v1/billing/portal-session`
- `POST /v1/marketplace/:listingId/checkout`
- `POST /v1/sellers/onboarding-link`
- `GET /v1/sellers/balance`
- `POST /internal/stripe/webhook`

Todas as mutações financeiras e eventos externos exigem idempotência.

## 13. Segurança, privacidade e abuso

- sandbox forte; nunca Docker compartilhado sem camada apropriada para código não confiável;
- filesystem efêmero e separado por run;
- rede bloqueada por padrão ou allowlist explícita;
- sem acesso a metadata endpoints da nuvem ou rede interna;
- secrets em vault, criptografados e injetados por referência;
- mascaramento de secrets em logs e outputs;
- limite de payload, rate limit, replay protection e timestamps em assinaturas;
- allowlist de tools/capabilities por deployment;
- scanner de artefatos e política de dependências;
- limites por conta e por endpoint antes de enfileirar;
- orçamento mensal e hard stop configurável;
- retenção configurada para payload, logs, artifacts e snapshots;
- trilha de auditoria para publish, deploy, secret, trigger, purchase, refund e payout;
- processo de denúncia, takedown e suspensão de vendedor/pacote;
- termos claros sobre dados enviados a provedores de modelo e conectores.

## 14. Requisitos funcionais

### Cloud

- CF-01: conta sem entitlement pago não cria nem ativa webhook.
- CF-02: perda/cancelamento de assinatura impede novos triggers após a tolerância definida, sem apagar histórico.
- CF-03: cada trigger aceito produz no máximo uma run para a mesma chave idempotente.
- CF-04: uma run sempre referencia versão/digest imutável.
- CF-05: falha de worker é recuperável por lease/heartbeat sem dupla cobrança.
- CF-06: uso é atribuído a tenant, deployment, run e período.
- CF-07: callback é assinado e tem retry com backoff e dead-letter state.
- CF-08: usuário consegue cancelar execução e revogar endpoint/secret.
- CF-09: limites são verificados no ingresso e novamente no início da execução.
- CF-10: logs e resultados nunca retornam valores de secrets conhecidos.

### Marketplace

- MP-01: preço é armazenado em minor units, moeda ISO e versão de listing.
- MP-02: pagamento confirmado concede entitlement uma única vez.
- MP-03: pacote pago não pode ser baixado nem executado sem entitlement válido.
- MP-04: comprador sempre recebe a versão adquirida; updates pagos/grátis são política explícita.
- MP-05: vendedor vê bruto, comissão, processamento, reembolsos e líquido.
- MP-06: refund/dispute altera ledger e entitlement conforme política auditável.
- MP-07: pacote suspenso não aceita novas vendas; tratamento de compradores existentes é explícito.

## 15. Requisitos não funcionais e SLOs iniciais

- ingress do webhook: p95 < 500 ms até `202`, excluindo cold start externo;
- durabilidade: evento aceito não pode ser perdido;
- dispatch: p95 < 10 s até início do worker no MVP;
- disponibilidade do ingress/control plane: alvo 99,9% após beta;
- isolamento: nenhuma leitura/escrita entre tenants em testes de segurança;
- metering: 100% das runs terminais reconciliadas com usage ledger;
- billing webhooks: processáveis novamente sem efeitos duplicados;
- observabilidade: correlation id ponta a ponta entre delivery, run, attempt e callback.

## 16. Métricas de sucesso

### North star inicial

**Execuções cloud úteis concluídas por conta paga por semana**, onde “útil” significa terminal `completed` e resultado consumido pela UI/API/callback.

### Funil

- visitante → conta;
- conta → teste de webhook;
- teste → assinatura;
- assinatura → primeira automação ativa;
- automação ativa → segunda semana com run útil;
- listing visto → checkout → entitlement → primeira execução/instalação.

### Guardrails

- margem bruta por plano e por run;
- taxa de runs duplicadas;
- falhas por sandbox/provider/model/tool;
- tempo em fila e cold start;
- custo médio e p95 por run;
- chargebacks/refunds/fraude;
- incidentes de isolamento ou vazamento de secret;
- suporte por 100 runs/vendas.

## 17. Fases de entrega

### Fase 0 — validação comercial e técnica (2–3 semanas)

- 8–12 entrevistas com operadores de Datadog/GitHub/Jira e criadores de agentes;
- landing page com proposta e preço hipotético;
- protótipo clicável de webhook → run → resultado;
- spike de dois backends de sandbox com uma agência real;
- medir cold start, custo, cancelamento, rede, filesystem e log streaming;
- validar Stripe Connect, impostos e seller onboarding no país de operação.

Gate: pelo menos 3 design partners aceitam configurar evento real e 2 demonstram intenção concreta de pagar.

### Fase 1 — private beta de Lilka Cloud

- assinatura Pro;
- deployment versionado;
- webhook genérico + Datadog;
- fila, sandbox, BYOK, usage ledger, UI de runs e limites;
- operação manual assistida para até 10 contas.

Gate: 100 runs reais, zero duplicação financeira, nenhuma quebra de isolamento, margem variável conhecida e retenção semanal observável.

### Fase 2 — marketplace pago

- seller onboarding;
- checkout de pacote único;
- order/payment/ledger/entitlement;
- refund e payout;
- “comprar e executar” para assinantes cloud.

### Fase 3 — expansão

- Team/RBAC;
- API keys e triggers adicionais;
- schedules;
- workspaces persistentes e Git remoto;
- créditos/modelos gerenciados;
- pricing por uso mais sofisticado;
- assinaturas de pacote e revenue share recorrente.

## 18. Alternativas consideradas

### Subir o servidor local inteiro por cliente

Rejeitada para MVP. Mistura control plane, banco local, processos, tools e filesystem em uma unidade difícil de isolar, atualizar e medir.

### Kubernetes próprio desde o início

Adiado. Dá controle e possível redução de custo em escala, mas antecipa operação de sandbox multi-tenant antes de validar demanda. Um backend abstrato permite migrar depois.

### Cobrar somente por execução

Não recomendado inicialmente. Receita fica imprevisível e não cria uma barreira simples para webhooks. Mensalidade + franquia + excedente equilibra previsibilidade e custo.

### Incluir marketplace pago no mesmo primeiro release

Não recomendado. Cloud billing e marketplace payouts têm riscos financeiros e jurídicos diferentes. Compartilham identity/entitlements/ledger, mas devem ter gates independentes.

## 19. Riscos e respostas

- **Prompt injection pelo webhook:** mapper tipado, delimitadores de dados, políticas fixas e tools mínimas.
- **Código malicioso em pacote:** sandbox forte, análise, capabilities declaradas e kill switch.
- **Conta comprometida gera custo:** budgets, rate limits, anomalia, secret rotation e hard cap.
- **BYOK reduz conveniência:** wizard de secret e presets; créditos Lilka só após unit economics.
- **Cold start prejudica incidentes:** snapshots/warm pools apenas depois de medir demanda.
- **Pacote comprado muda:** artifact/version digest imutável.
- **Chargeback após download:** ledger e entitlement revogável; proteção perfeita contra cópia não é objetivo.
- **Responsabilidade tributária/payout:** validação contábil/jurídica e Stripe Connect antes do beta pago.
- **Dependência do sandbox vendor:** interface própria, job spec portável e armazenamento fora do provider.

## 20. Questões abertas para discovery

### Mercado

1. O primeiro ICP é desenvolvedor individual, consultoria/agency ou time de plataforma?
2. O comprador paga mais por disponibilidade, conveniência, governança ou economia de execução?
3. Quais três triggers têm frequência e urgência reais além do Datadog?
4. O cliente aceita BYOK ou espera que tokens estejam incluídos?

### Produto

5. Uma assinatura pertence a pessoa ou organização desde o primeiro release?
6. Resultado padrão deve ser callback, Slack, email ou somente API/UI?
7. Quanto tempo logs e payloads devem permanecer disponíveis?
8. Pacotes pagos incluem updates futuros ou apenas a versão comprada?

### Execução

9. Quais tools e conectores são obrigatórios para os design partners?
10. O MVP precisa editar repositório ou pode começar com investigação/read-only?
11. Qual duração, memória e concorrência cobrem 80% dos casos?
12. Há necessidade de IP fixo/VPC/VPN já no beta?

### Negócio e compliance

13. Em qual país/entidade o Lilka vai faturar e receber vendas?
14. Em quais países os primeiros vendedores e compradores estarão?
15. Quem assume refunds, chargebacks, impostos e suporte do pacote?
16. Qual licença mínima e política de takedown serão exigidas?

## 21. Experimentos prioritários

1. **Concierge Datadog:** operar cinco incidentes reais via webhook e medir utilidade/latência.
2. **Willingness to pay:** apresentar US$ 19, US$ 29 e US$ 39 com franquias idênticas a grupos diferentes.
3. **Sandbox bake-off:** mesma agência em Modal e Cloudflare; medir setup, cold start, custo, streaming, cancelamento, rede e persistência.
4. **Permission comprehension:** testar se usuários entendem capabilities do pacote antes de ativar.
5. **Creator economics:** entrevistar cinco criadores sobre preço, comissão, updates, suporte e payout mínimo.
6. **Fake-door marketplace:** botão de compra com interesse registrado, sem capturar pagamento, para medir demanda antes da operação financeira completa.

## 22. Critérios para sair do discovery

- ICP inicial e caso de uso primário escolhidos;
- três design partners nomeados;
- modelo de cobrança testado com intenção de pagamento;
- sandbox backend escolhido por evidência;
- política de BYOK/créditos decidida;
- entidade de assinatura (user ou organization) decidida;
- fluxo financeiro do marketplace validado com contabilidade/jurídico;
- threat model e limites do MVP aprovados;
- backlog técnico da Fase 1 estimado.

## 23. Fontes externas usadas no discovery

- Stripe, usage-based billing e meters: https://docs.stripe.com/billing/subscriptions/usage-based/how-it-works
- Stripe Connect, marketplaces: https://docs.stripe.com/connect/marketplace
- Stripe Connect, tipos de cobrança: https://docs.stripe.com/connect/charges?locale=pt-BR
- Stripe Tax para marketplaces: https://docs.stripe.com/tax/tax-for-marketplaces
- Modal Sandboxes: https://modal.com/docs/guide/sandboxes
- Modal networking/security: https://modal.com/docs/guide/sandbox-networking
- Modal snapshots: https://modal.com/docs/guide/sandbox-snapshots
- Cloudflare Sandbox SDK: https://developers.cloudflare.com/sandbox/
