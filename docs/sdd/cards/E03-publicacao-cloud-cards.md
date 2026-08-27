# E03 — Cards de publicação e deployment cloud

## CLOUD-020 — Definir manifesto cloud-compatible

**Resultado:** pacote declara tudo que precisa para executar fora do desktop.

**Escopo:** schema versionado para runtime, tools, network, secrets, filesystem, duration e entrypoint; compatibilidade retroativa; documentação.

**Aceite:** schema rejeita capacidades desconhecidas; defaults são restritivos; pacote local existente continua importável, mas não vira cloud-compatible implicitamente.

**Dependências:** E01.

## CLOUD-021 — Gerar snapshot executável de agente/agência

**Resultado:** publicação captura identidade e dependências completas do runtime Lilka.

**Escopo:** agente/agência, steps, prompts, skills, tools, model requirements e links permitidos; canonicalização; digest; provenance.

**Aceite:** duas publicações iguais geram mesmo digest; dependência ausente falha; secret nunca entra no snapshot; agência executada mantém ordem/quality gates.

**Dependências:** CLOUD-020.

## CLOUD-022 — Criar pipeline de validação e análise de pacote

**Resultado:** artefatos incompatíveis ou perigosos não chegam ao execution plane.

**Escopo:** schema, tamanho, dependências, paths, scripts/binários, SBOM/inventory, capabilities e status `pending/approved/rejected/quarantined`.

**Aceite:** relatório de validação é persistido e visível; alteração exige nova versão; pacote rejeitado não cria deployment; falso positivo pode ser revisado com auditoria.

**Dependências:** CLOUD-021.

## CLOUD-023 — Modelar deployment e revisões

**Resultado:** cliente possui configuração operacional separada do listing/pacote.

**Escopo:** `CloudDeployment`, revisão imutável, tenant, artifact digest, target agent/agency, policy, bindings e status; activate/deactivate.

**Aceite:** run referencia revisão exata; editar configuração cria revisão; deployment desativado rejeita trigger; listing removido não reescreve histórico.

**Dependências:** CLOUD-004, CLOUD-022.

## CLOUD-024 — Implementar preflight de execução

**Resultado:** problemas de modelo, tool, secret, network ou filesystem são encontrados antes da ativação.

**Escopo:** resolver capabilities contra backend/região/plano; bindings; BYOK; timeout; dry run opcional.

**Aceite:** resposta lista erros acionáveis; ativação falha fechada; preflight é refeito quando revision, plano ou binding muda.

**Dependências:** CLOUD-023, CLOUD-051, CLOUD-041.

## CLOUD-025 — Promover, fazer rollback e suspender versões

**Resultado:** operação muda versão com segurança e responde a pacote comprometido.

**Escopo:** promotion explícita; rollback; kill switch por artifact/version/deployment; impacto em endpoints; audit log.

**Aceite:** novas runs usam somente revisão promovida; runs em andamento mantêm snapshot; suspensão global bloqueia dispatch; rollback é uma nova mudança auditada.

**Dependências:** CLOUD-023, CLOUD-024.
