# OAuth real — escopo ainda não comprovado e pré-requisitos

Esta revisão é somente leitura. Não iniciou login, refresh, consentimento, inferência paga ou CLI pessoal. A descoberta pelo Access Broker retornou zero integrações para OpenAI e GitHub Copilot. A busca OAuth encontrou um conector financeiro pessoal e uma integração antiga de validação VPS sem tools expostas; nenhum oferece conta de QA substituível para estes provedores. Não se usou esse acesso pessoal como alternativa.

## Fluxos distintos

O login da conta Lilka/Google e a sincronização de tenant são diferentes das conexões de assinatura de modelo do Lilka Free. O catálogo anunciado por `oauthSupportedProviders` expõe somente OpenAI e GitHub Copilot. Configurações declarativas Google/Slack/Notion/Microsoft/Jira/Asana não equivalem a esses provedores suportados e não são prova de integração funcional.

### OpenAI via authorization code + PKCE

Continua pendente a jornada real de **substituição** de conexão: conectar conta QA, reabrir, editar/cancelar, rejeitar candidato inválido mantendo anterior, promover candidato válido e executar prompt no backend esperado. State/PKCE, promoção/CAS, modelo autenticado e rollback foram exercitados com fixtures; resposta textual Cursor não comprova esse OAuth.

Pré-requisitos concretos: conta QA dedicada com assinatura/entitlement aos modelos anunciados; autorização para consentir e executar o prompt de validação; perfil Lilka descartável com diretório de dados e cofre próprios; navegador isolado que não reutilize a conta pessoal; loopback `127.0.0.1` nas portas 1455 ou 1457 livre para `/auth/callback`; conectividade com os endpoints de autorização/token e de catálogo Codex usados no código. A URL de consentimento/state e os tokens não devem entrar em artefatos. O cliente público já está definido no contrato; não é necessário copiar segredo de um cliente OAuth pessoal.

### GitHub Copilot via runtime oficial

O contrato executa o CLI com COPILOT_HOME derivado de LILKA_DATA_DIR e remove tokens GitHub herdados do ambiente durante login explícito. O perfil QA deve ser criado desde o início em diretório descartável, com conta QA licenciada e consentimento em navegador isolado; o runtime oficial deve estar disponível. Não se deve fazer login no diretório de CLI pessoal.

Uma conexão já connected é deliberadamente bloqueada para substituição no mesmo perfil, pois não há staging de login isolado e promoção/rollback de credenciais de CLI nesse contrato. Portanto uma conta QA sozinha permite provar **primeira conexão** em perfil novo, mas não encerra a pendência de substituição de conta conectada. Essa fronteira exige implementação de staging suportado pelo runtime antes de uma prova segura de replacement; não se recomenda apagar autenticação pessoal para contornar a guarda.

### Revisão do contrato instalado de staging Copilot

Inspeção local do `@github/copilot-sdk` **1.0.11** e do CLI distribuído, sem executar autenticação:

- `README.md:100` e `dist/types.d.ts` documentam `baseDirectory`/`COPILOT_HOME` como diretório de configuração e sessões. Isso não estabelece, por si só, isolamento do armazenamento de credenciais do sistema operacional.
- O comando `login` em `@github/copilot-darwin-arm64/app.js` cria `ProcessAuthHandle({configDir})`, chama o fluxo web e persiste a autenticação. Quando o Keychain não está disponível, solicita consentimento explícito para armazenamento em texto simples. O binding nativo `runtime.node` contém referências ao armazenamento macOS Keychain e a `/github/credentialRegistrationId`.
- A referência de registro sugere indireção de credenciais, mas não documenta a derivação de identidade por perfil, exclusividade do registro, cancelamento, logout ou rollback. Nenhuma opção pública identificada permite selecionar um cofre de credenciais descartável para o comando de login. Não se inferiu que dois diretórios impliquem dois cofres independentes.
- `dist/client.js`, método `buildRuntimeEnv`, define `COPILOT_DISABLE_KEYTAR=1` para `mode: 'empty'`. O cliente Lilka utiliza esse modo; o comando de login direto não configura essa variável. A primeira conexão real deve verificar se a autenticação persistida pelo CLI é lida pelo cliente nesse modo. Essa divergência é uma hipótese de integração a validar, não falha de login reproduzida.

**Decisão:** manter a guarda atual de substituição de conta conectada. Não foi implementado staging baseado somente em renomear/copiar diretórios, nem fluxo próprio de extração de tokens. Tal implementação poderia alterar o Keychain ativo antes da validação/CAS e não satisfaria preservação de credenciais. Testes com CLI sintético provariam apenas o fake, sem estabelecer essa propriedade do CLI oficial.

Para encerrar a substituição com segurança, é necessário um contrato oficial verificável de isolamento de persistência (incluindo Keychain), ou um mecanismo oficial de credencial candidata que o aplicativo possa validar e promover sem alterar a ativa. Depois disso, testar em usuário de sistema/perfil QA descartável: primeira conexão, candidato inválido, cancelamento, callback tardio, CAS concorrente, reinício, promoção válida e logout, com verificação de que a credencial anterior permanece utilizável até a promoção. Uma conta QA licenciada isoladamente não supre esse contrato de implementação. Nenhum login pessoal, leitura de valores de credenciais ou alteração do Keychain ocorreu nesta revisão.

## Preservação e resultado necessário

Antes/depois, verificar somente hashes privados ou booleanos das credenciais locais. Demonstrar identidade do backend por metadados seguros, IDs de run e resposta esperada; não por HTTP 200 de catálogo público. Interromper se a ferramenta pedir reaproveitar ou alterar a sessão pessoal. A operação precisa terminar com a conexão QA funcional e os artefatos sintéticos contidos no perfil descartável, preservando todas as conexões pessoais.
