# Lilka Free: configuração guiada e execução automática

Pedido: manter o Lilka Free com seleção automática gratuita, sem opções ACP; iniciar as conexões ACP antes de pedir chaves, um serviço por vez num modal.

## Decisões

- Implementação inicialmente isolada a partir de `7b743c3f4`; após a atualização das regras do usuário, todas as alterações foram trazidas para o workspace original, na branch `feature/action-surface`. As alterações preexistentes foram preservadas por comparação de conteúdo. Não houve commit, push, PR ou deploy.
- A interface mantém o único modelo virtual Lilka Free. Recursos reais são resolvidos apenas na execução, usando a fila e o fallback existentes; não recriar o roteador cognitivo removido.
- Opções ACP salvas não participam do Lilka Free. Quando houver seletor nativo, escolher a opção gratuita e o modo padrão de agente; falhar e tentar o próximo backend se a opção gratuita não puder ser aplicada.
- Instalações/autenticações ACP começam juntas. O handshake nativo já inicia a autenticação dos agentes; agentes sem autenticação scriptável reportam o resultado real, sem afirmar login concluído.
- Sites de chaves abrem individualmente. Salvar só avança após sucesso; falhas mantêm a entrada, pular limpa o campo. Chaves existentes são omitidas do fluxo guiado, mas podem ser substituídas individualmente.
- O lote de login em andamento é reutilizado ao reabrir o modal. Autenticação interativa tem até 10 minutos para preservar os callbacks do navegador; probes de conectividade mantêm o timeout anterior. O modal pode ser fechado durante os logins, mas não durante o salvamento de uma chave.
- Credenciais permanecem nas operações existentes e não entram em respostas ou no registro.

## Validação

- Validação na branch atual: 55 testes unitários de backend, 14 de interface/apresentação, 63 de protocolo ACP e 1 smoke de integração passaram; o arquivo ACP mantém 1 teste previamente ignorado.
- O smoke inicializa os módulos reais de mensagens/provedores com SQLite, resolve a fachada para recursos gratuitos e confirma que a configuração persistida não é alterada. Os testes de protocolo verificam os setters nativos e rejeitam erro ou confirmação que mantém um modelo pago.
- `bun run typecheck`, Biome nos arquivos alterados e `git diff --check` passaram. Biome reporta avisos existentes em código fora dos trechos da feature.
- Regressão de conversas/etapas: 25 passaram e 2 falharam por expectativa de `contextOverhead[0]` vazio, enquanto o runtime fornece `system`. As mesmas duas falhas foram reproduzidas usando a versão anterior do arquivo de geração; não foram alteradas nesta tarefa.
- Pendente: autenticação real no navegador e consumo das cotas das contas externas. Os testes usam transportes simulados e banco real; não comprovam login nem disponibilidade de cota de cada conta.
