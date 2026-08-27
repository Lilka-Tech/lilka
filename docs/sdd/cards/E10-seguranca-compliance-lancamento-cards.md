# E10 — Cards de segurança, compliance e lançamento

## CLOUD-090 — Threat model multi-tenant e sandbox

**Resultado:** principais assets, atores, trust boundaries e abusos possuem controles/owners.

**Escopo:** webhook injection/replay, tenant breakout, sandbox escape, secret theft, SSRF, supply chain, billing fraud e insider access; data-flow diagrams.

**Aceite:** mitigação mapeada a cards/testes; riscos aceitos têm owner/data; revisão externa ou independente cobre isolation path; blockers de launch identificados.

**Dependências:** design E01–E08.

## CLOUD-091 — Security test suite e revisão de dependências

**Resultado:** controles críticos são verificáveis continuamente.

**Escopo:** tenant negative tests; SSRF; secret canaries; package traversal; webhook replay; authz fuzz cases; SCA/container scan/SBOM.

**Aceite:** suite roda no CI bounded; findings críticos bloqueiam release; exceções expiram; imagem implantada corresponde ao digest analisado.

**Dependências:** CLOUD-006, CLOUD-022, CLOUD-033, CLOUD-045, CLOUD-052, CLOUD-055.

## CLOUD-092 — Políticas de privacidade, retenção e processamento

**Resultado:** cliente entende quais dados são coletados, processados e retidos.

**Escopo:** privacy policy/DPA draft; subprocessors; regiões; model providers; retention matrix; export/delete; incident notice.

**Aceite:** produto e política coincidem; defaults documentados; opt-ins registrados; deletion/export testados; gaps jurídicos bloqueiam launch conforme risco.

**Dependências:** CLOUD-066, CLOUD-090.

## CLOUD-093 — Termos de cloud, marketplace e licenças

**Resultado:** responsabilidades entre Lilka, operador, buyer e seller são explícitas.

**Escopo:** acceptable use; ownership/output; package license; support/update; takedown; refunds/disputes; fees/payout; prohibited content.

**Aceite:** aceite versionado e auditável; seller aceita termos antes de pago; buyer vê licença antes da compra; alteração material possui estratégia de reconsent.

**Dependências:** CLOUD-070, CLOUD-071, CLOUD-079.

## CLOUD-094 — Validar estrutura fiscal e financeira

**Resultado:** fluxo Stripe/Connect é permitido nos países alvo e obrigações são conhecidas.

**Escopo:** entidade/país Lilka; merchant/marketplace responsibility; impostos; invoices; KYC; cross-border; chargeback; reserva; contabilidade.

**Aceite:** parecer contábil/jurídico registrado; charge type escolhido; países suportados definidos; fee model revalidado; casos não suportados bloqueados no produto.

**Dependências:** discovery, CLOUD-071, CLOUD-072.

## CLOUD-095 — Backup, restore e continuidade

**Resultado:** control plane e artifacts podem ser recuperados com RPO/RTO definidos.

**Escopo:** Postgres PITR; object storage/versioning; queue recovery; vault dependency; config/infra as code; restore drill.

**Aceite:** restore em ambiente isolado é demonstrado; RPO/RTO medidos; secrets não entram em backups inseguros; documentação identifica dados não recuperáveis.

**Dependências:** CLOUD-048, CLOUD-050, CLOUD-065.

## CLOUD-096 — Ambientes, CI/CD e estratégia de rollout

**Resultado:** releases são promovidos e revertidos sem misturar clientes/dados.

**Escopo:** DEV/staging/PRD; secrets/Stripe accounts separados; migrations; feature flags; canary; worker/control plane compatibility; rollback.

**Aceite:** artifact digest promovido; staging exerce billing/webhook/sandbox; migration forward/backward compatível durante rollout; rollback ensaiado.

**Dependências:** implementação E01–E09.

## CLOUD-097 — Private beta e go-live checklist

**Resultado:** primeiros clientes entram com suporte e métricas explícitos.

**Escopo:** design partners; onboarding; quotas conservadoras; support channel; status/incidents; SLO baseline; legal/finance/security gates; feedback cadence.

**Aceite:** três design partners nomeados; owner por incidente; synthetic e kill switch testados; zero blocker crítico aberto; decisão go/no-go e evidências registradas.

**Dependências:** CLOUD-067, CLOUD-091–096, experiência crítica de E09.
