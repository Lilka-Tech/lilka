---
name: access-broker
description: Use para consultar ou operar serviços externos pessoais e corporativos por meio do Access Broker MCP. Inclui descoberta, credenciais gerenciadas, VPN, operações pendentes e validação do resultado. Arquivos e testes exclusivamente locais usam as ferramentas locais.
---

# Access Broker

Use o MCP `access-broker` vinculado a este agente. Ele reutiliza o adapter e as contas deste computador; não há tokens a copiar para prompts, arquivos de memória ou configurações de projeto.

## Descobrir e executar

Se o app tiver sido reaberto e o MCP estiver desconectado, use as ferramentas locais de workspace `list_mcps` e `connect_mcp` para reconectar o cadastro existente `access-broker`. Não crie outro MCP nem altere suas credenciais. A conexão de processo não persiste entre reinícios. Se essas ferramentas estiverem disponíveis por descoberta, localize o grupo de administração de MCPs antes de usá-las.

1. Chame `list_integrations` com o serviço ou cliente da tarefa. Consulte `access_status` quando precisar verificar a conexão. Não assuma que ter o Broker conectado significa que todos os serviços estão autenticados.
2. Chame `list_tools` com a integração descoberta. Leia o schema atual e identifique a ferramenta final, os argumentos e o alvo. Não invente nomes, IDs ou parâmetros de paginação; use apenas o contrato retornado.
3. Confirme cliente, conta, ambiente, repositório e recurso. Execute com `call_tool({integration, tool, arguments})` somente dentro do escopo solicitado.
4. Releia o recurso e verifique o efeito. Diferencie configuração salva, operação iniciada, execução concluída e resultado comprovado.

O Broker prepara autenticação, VPN e MFA quando possível. Não abra uma segunda rota com CLI, HTTP direto, navegador ou outro MCP para contornar uma integração disponível ou com falha. Arquivos locais e testes sem dependência externa não precisam passar pelo Broker.

## Autorizações

Uma consulta não autoriza implementação, deploy, exclusão, publicação ou alteração de ticket. Use a autorização já dada para a tarefa; não peça confirmação redundante. Antes de publicar comentários, mensagens ou documentos para terceiros, mostre o texto e obtenha aprovação do usuário. Uma skill não autoriza comunicações por conta própria.

Não exponha segredos. Use referências gerenciadas pelo Broker e mantenha credenciais de clientes e ambientes separadas. Não armazene senhas, tokens, payloads pessoais ou arquivos .env em memórias, skills ou logs de saída.

## Operação pendente ou falha

- Se houver operationId pendente, acompanhe o mesmo ID com `get_operation`; não inicie a operação novamente.
- Em timeout ou resultado ambíguo de escrita, releia o alvo antes de repetir. Se não for possível determinar o estado, interrompa novas escritas naquele alvo e relate a lacuna.
- Confira o schema, `access_status` e o erro sanitizado. Para falha de conector, delegue diagnóstico/reparo quando houver subagentes e escopo para isso. Retome pela interface do Broker após validar o reparo.
- Configurar ou reparar conectores não autoriza operações externas adicionais nem ampliação de permissões. Preserve credenciais, ambiente, alvo e restrições existentes.
- Se uma confirmação humana de MFA for inevitável, explique a ação específica necessária. Não solicite que o usuário envie senhas ou tokens na conversa.

## Concluir

Informe o resultado, a evidência consultada e qualquer limitação. Erros devem preservar códigos e nomes exatos, com dados sensíveis removidos. Ausência de log não prova ausência de execução.
