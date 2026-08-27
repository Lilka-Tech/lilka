# E08 — Cards do marketplace pago

## CLOUD-070 — Formalizar listing version, preço e licença

**Resultado:** o item comprado é imutável e comercialmente explícito.

**Escopo:** `ListingVersion`; minor units; currency; licença; update policy; support metadata; seller tenant; status; digest.

**Aceite:** preço/version não muda após publicação; nova condição cria versão; pacote gratuito continua suportado; UI/API não interpreta inteiro como unidade principal.

**Dependências:** CLOUD-021, CLOUD-004.

## CLOUD-071 — Modelar seller account e onboarding

**Resultado:** criador apto pode receber payout.

**Escopo:** seller profile tenant-scoped; Stripe connected account; onboarding state; capabilities; country; payout status; terms acceptance.

**Aceite:** pacote pago só publica com seller habilitado; webhook atualiza status idempotentemente; PII mínima fica no Lilka; conta não pode ser ligada a tenant alheio.

**Dependências:** CLOUD-003, CLOUD-010.

## CLOUD-072 — Definir comissão e economics configuráveis

**Resultado:** taxa Lilka é previsível, versionada e cobre custos.

**Escopo:** fee policy por data/plano/categoria; percentual e mínimo; simulação de processing/refund; disclosure ao seller e buyer.

**Aceite:** order grava snapshot da policy; mudança futura não altera venda passada; valores arredondam em minor units; total = componentes do ledger.

**Dependências:** CLOUD-070, CLOUD-071.

## CLOUD-073 — Criar order e checkout de pacote único

**Resultado:** comprador inicia compra de uma versão exata.

**Escopo:** `Order`; price snapshot; buyer/seller tenant; Stripe Checkout/Connect flow; metadata; idempotência; expiração.

**Aceite:** checkout nunca aceita preço do cliente; uma order tem um seller/version; repetição não cria cobrança paralela; comprador não compra item indisponível/próprio segundo política.

**Dependências:** CLOUD-070, CLOUD-071, CLOUD-072.

## CLOUD-074 — Processar pagamentos e conceder entitlement

**Resultado:** pagamento confirmado libera pacote exatamente uma vez.

**Escopo:** `Payment`; handlers Connect; order state; entitlement origin `purchase`; version/license; email/event; download access.

**Aceite:** duplicação/out-of-order converge; success redirect não concede acesso; entitlement aponta para payment/order; falha não libera pacote.

**Dependências:** CLOUD-012, CLOUD-073.

## CLOUD-075 — Criar ledger de marketplace

**Resultado:** bruto, comissão, processamento, seller payable e ajustes são reconciliáveis.

**Escopo:** double-entry ou ledger balanceado; sale/platform fee/processor fee/refund/dispute/payout; currency; provider references; reconciliation.

**Aceite:** lançamentos balanceiam; não são editados, apenas compensados; order/payment/payout rastreáveis; relatório confere com provider em fixtures.

**Dependências:** CLOUD-072, CLOUD-074.

## CLOUD-076 — Payout e saldo do vendedor

**Resultado:** seller acompanha e recebe valores elegíveis.

**Escopo:** pending/available/reserved/paid; payout schedule/minimum; provider transfers; failed payout; statement.

**Aceite:** não paga venda refundable/reserved; payout duplicado é impossível; falha retorna estado correto; seller vê breakdown sem dados do comprador além do necessário.

**Dependências:** CLOUD-075.

## CLOUD-077 — Refunds, disputes e revogação

**Resultado:** reversões financeiras e de acesso seguem política consistente.

**Escopo:** full refund MVP; dispute lifecycle; compensating ledger; entitlement revoke/suspend; acesso histórico; seller balance negative policy.

**Aceite:** evento duplicado não duplica ajuste; refund revoga novas instalações/runs conforme termos; histórico permanece; seller e buyer recebem estado claro.

**Dependências:** CLOUD-074, CLOUD-075, CLOUD-076.

## CLOUD-078 — Enforcement de licença em download e cloud run

**Resultado:** pacote pago exige entitlement válido em todos os canais.

**Escopo:** ampliar policy atual; version/update policy; download local; deployment/run; shared tenant membership; cache invalidation.

**Aceite:** URL/API direta não contorna; revogação invalida cache; owner mantém direito; licença do pacote não libera cloud sem Pro.

**Dependências:** CLOUD-074, CLOUD-077, CLOUD-013, CLOUD-023.

## CLOUD-079 — Moderação, denúncia e takedown

**Resultado:** Lilka pode responder a malware, fraude e violação de direitos.

**Escopo:** report; review queue; listing/artifact/seller suspension; reason; buyer treatment; appeal; audit; scanner hook.

**Aceite:** suspensão impede novas vendas/deployments; política define runs existentes; operação não apaga evidência; comunicação e reversão são rastreáveis.

**Dependências:** CLOUD-022, CLOUD-063, CLOUD-070.
