# Phase 4 — OAuth e substituição segura de credenciais

## Resultado implementado

O fluxo OpenAI continua usando os endpoints oficiais já definidos no catálogo. Nenhum endpoint configurável de produção foi adicionado. A autorização candidata permanece em memória até validar o catálogo autenticado de modelos e promover a conexão por CAS. A UI oferece **Substituir conta** e **Cancelar**, preserva a identidade da conexão anterior durante a tentativa e não exige desconectá-la antes de validar a nova.

O snapshot de CAS é capturado no início da autorização, contendo somente ID e revisão; uma edição ocorrida durante o consentimento não é adotada como nova base para sobrescrita. O repositório coordena transações SQLite pelo coordenador existente, atualiza a linha com condição de revisão e usa revisão monotônica. Campos opcionais de identidade/tokens omitidos no candidato são limpos, evitando reutilizar o account header ou ID token da conta anterior.

## Lifecycle e falhas

- A promise do callback nasce no início, evitando perder um callback recebido antes da RPC de conclusão.
- O listener aceita somente GET no caminho exato. State inválido não encerra o fluxo legítimo. Um callback é consumido uma vez; replay concorrente não repete a troca de código.
- Cancelamento e substituição de fluxo invalidam o candidato. A troca HTTP de tokens possui abort e deadline de 15 segundos. O listener expira em cinco minutos; o resultado já autorizado também possui retenção máxima de cinco minutos se a UI nunca concluir. O shutdown fecha o fluxo.
- O callback informa que a autorização foi recebida e orienta voltar ao Lilka para validar/concluir. Não anuncia conexão antes da promoção.
- Corpos de erro do provedor não são enviados à UI ou ao logger. A resposta de tokens valida access token, refresh token, tipo de ID token e validade positiva quando informada.
- O fechamento da UI cancela o fluxo. Se o início retornar depois do unmount, a UI cancela novamente e não abre a autorização nem solicita conclusão.

## Renovação e concorrência

A renovação agrupa chamadas concorrentes do mesmo snapshot e promove tokens rotacionados com CAS. Uma resposta antiga não sobrescreve uma conta substituída. Rejeição de autenticação altera o status somente se a revisão ainda coincide; falhas de rede/timeout/503 preservam credenciais/status. Se o provedor omitir `expires_in`, mantém-se o prazo anterior, inclusive expirado, evitando transformar um token renovado em permanentemente válido. Isso pode exigir nova renovação nas próximas chamadas até o provedor informar um prazo; não se inventa validade infinita.

## Evidências locais

`bun test test/integration/server/lilka/oauth-connections test/unit/server/lilka/modules/oauth-connections` — **29 testes, 114 assertions, zero falhas**. Inclui HTTP loopback real, PKCE/state, callback antecipado, replay concorrente, cancelamento durante token exchange, expiração sem completion RPC, catálogo HTTP autenticado, armazenamento SQLite cifrado, candidato inválido preservando anterior, CAS stale, rotação de refresh, 503 preservando conta e duas promoções concorrentes em uma conexão SQLite.

`bun test test/unit/client/lilka/features/billing/oauth-replacement.dom.test.tsx` — **2 testes, 9 assertions, zero falhas**. Valida substituição explícita, conta anterior visível, cancelamento sem disconnect e resposta de início tardia após unmount. Os endpoints de teste são alterados apenas no objeto do catálogo em memória e restaurados em `finally`; não há mudança de configuração persistida nem credencial pessoal.

## Verificação externa e limite real

Descoberta Access Broker executada nesta rodada: busca OAuth encontrou somente a integração antiga de validação VPS, sem ferramentas expostas, e Pluggy pessoal. Busca GitHub Copilot retornou zero integrações. `hostinger-vps` oferece operações de infraestrutura e confirmou VPS disponível; isso não fornece uma conta QA OpenAI/Copilot com assinatura/licença nem consentimento substituível. Não se executou login pessoal, refresh pessoal, alteração de Keychain, compra ou publicação para contornar esse limite.

As jornadas HTTP/SQLite acima usam um emissor e catálogo sintéticos e **não comprovam OAuth real OpenAI ou Copilot**. A prova real ainda requer conta QA licenciada, autorização de consentimento e perfil descartável, conforme `oauth-real-qa-prerequisites.md`.

A substituição Copilot continua bloqueada: `COPILOT_HOME` isola configuração/sessões, mas não estabelece contrato de isolamento do Keychain do CLI oficial. O runtime instalado persiste por `ProcessAuthHandle` e possui referência de registro de credencial no armazenamento nativo. Não foi implementada cópia/renomeação de perfil como falsa garantia de isolamento, nem armazenamento plaintext. A divergência de leitura de Keychain em SDK `mode: empty` permanece uma hipótese de QA real documentada. Nenhum teste utilizou o CLI pessoal.
