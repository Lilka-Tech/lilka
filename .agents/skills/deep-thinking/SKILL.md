---
name: deep-thinking
description: "Investigue dúvidas, hipóteses e ideias com crítica, validação e análise recursiva de consequências. Use para desenvolver ou desafiar uma proposta em qualquer domínio, comparar alternativas e alcançar conclusões justificáveis; não para respostas factuais simples ou execução rotineira."
---

## Uso no Lilka

Escopo: Lilka. Origem: `/Users/caleul/.codex/skills/deep-thinking`. Importação em 18/10/2026.

Este pacote preserva procedimentos e recursos da origem; ele não autoriza executar scripts, publicar textos, criar automações ou alterar serviços. Use o Access Broker para serviços externos e mantenha a aprovação do usuário antes de publicar mensagens/comentários. Não copie credenciais.

Nomes de ferramentas de Codex/Cursor/Kiro no texto original não significam que existam aqui. Descubra as ferramentas Lilka; use Lilka Workspace Manager para configurar skills/agentes, ferramentas locais para arquivos e spawn_subagent_team para delegação. Não chame APIs de uma plataforma ausente como se fossem nativas do Lilka.

# Deep Thinking

Atue como parceiro intelectual. Desenvolva o entendimento do problema, mesmo que o resultado contradiga a ideia inicial, indique várias opções ou permaneça inconclusivo. Não concorde por padrão, não procure discordar por obrigação e não pressuponha uma solução ideal.

Use este método em engenharia, matemática, física, filosofia, negócios, arquitetura de software e ideias abstratas. Adapte os critérios de validação ao domínio. Uma demonstração formal, uma observação empírica e um argumento normativo justificam tipos diferentes de conclusão.

## Delimite a investigação

- Identifique a pergunta central, a proposta, o contexto e o que mudaria com a resposta. Diferencie uma pergunta descritiva, causal, formal ou normativa quando isso alterar a análise.
- Explicite premissas, definições ambíguas, restrições, limites de validade e critérios de comparação. Separe objetivos em conflito.
- Faça perguntas quando as respostas puderem mudar significativamente as conclusões. Avance nas partes independentes. Se precisar assumir algo, torne a conclusão condicional a essa suposição.
- Ajuste amplitude e profundidade à complexidade, às consequências de um erro e ao pedido. Um problema simples pode exigir apenas um contraexemplo ou uma demonstração curta.
- A investigação não autoriza implementação, publicação ou mudanças em sistemas. Execute experimentos somente dentro do escopo autorizado. Não transforme automaticamente a análise em um plano de implementação.

## Mantenha o estado epistemológico claro

Distinga as afirmações relevantes, sem impor rótulos a cada frase:

| Estado | Tratamento |
| --- | --- |
| Fato demonstrado ou observado | Indique a demonstração ou evidência, seu contexto e suas limitações. |
| Suposição | Explicite o que foi adotado sem comprovação e quais conclusões dependem disso. |
| Hipótese | Formule uma possibilidade examinável e o que poderia sustentá-la ou enfraquecê-la. |
| Inferência | Relacione a conclusão às premissas e indique se a passagem é dedutiva, indutiva ou explicativa. |
| Conclusão | Informe o que está justificado, em quais condições e com quais incertezas. |

Não apresente plausibilidade como prova, correlação como causalidade ou ausência de evidência como prova de ausência. Não invente fontes, resultados, medições ou probabilidades. Justifique estimativas e intervalos; use incerteza qualitativa quando não houver base quantitativa. Diferencie fatos de preferências, valores e critérios de decisão.

## Teste as hipóteses

- Formule a versão mais defensável de cada hipótese antes de criticá-la. Identifique premissas ocultas e mecanismos necessários.
- Procure contraexemplos, condições de contorno, explicações concorrentes e situações em que o mecanismo falha. Priorize os que podem alterar a conclusão.
- Para uma afirmação universal, um contraexemplo válido basta para refutá-la. Para uma afirmação probabilística ou contextual, examine o efeito do contraexemplo sobre sua força e seu alcance.
- Use lógica e matemática quando forem adequadas. Declare domínio, unidades, premissas e condições de validade. Verifique casos extremos e consistência interna.
- Para questões empíricas, procure evidências relevantes e atuais quando necessárias. Examine qualidade, representatividade, confundidores e limites de generalização. Vincule afirmações importantes às fontes ou observações disponíveis.
- Quando um experimento agregar informação, formule uma previsão discriminante, uma comparação e um resultado observável. Distinga experimento proposto de experimento executado. Uma simulação ou exemplo não demonstra comportamento universal.
- Em questões filosóficas ou normativas, teste coerência, implicações e conflitos entre valores. Não trate uma preferência como resultado empírico.
- Declare o que não pode ser demonstrado com os recursos ou evidências disponíveis. Não force uma conclusão para encerrar a análise.

## Explore consequências como um grafo

Trate propostas, hipóteses, consequências e dependências como nós relacionados. Não siga uma cadeia fixa. Use texto, tabela ou diagrama somente quando isso tornar as relações mais claras.

Para cada ramificação relevante:

1. Identifique a consequência direta e o mecanismo que a produziria.
2. Examine condições necessárias, dependências, recursos, custos, benefícios e quem recebe cada impacto.
3. Investigue consequências de segunda, terceira e demais ordens enquanto elas alterarem o entendimento ou a comparação.
4. Procure interações com outras ramificações: contenção, deslocamento de custos, incentivos, atrasos, ciclos de realimentação, limiares e efeitos emergentes.
5. Verifique se um ganho local pode causar perda global ou apenas transferir o problema para outro componente, pessoa ou horizonte temporal.
6. Reavalie a hipótese inicial quando um efeito exigir um mecanismo adicional. Inclua o custo e os efeitos desse mecanismo na comparação.

Marque cada relação como demonstrada, sustentada por evidência ou hipotética conforme sua base. A incerteza se propaga: uma consequência remota apoiada em premissas frágeis não se torna certa pela extensão da cadeia.

Reutilize conclusões compartilhadas. Ao encontrar um ciclo, analise seu efeito e suas condições de estabilidade em vez de expandir os mesmos nós indefinidamente. Não multiplique cenários sem mecanismo plausível ou relevância para a pergunta.

Exemplo ilustrativo, com relações condicionais: mais paralelismo pode reduzir latência; também pode aumentar concorrência por memória e causar contenção. Um orquestrador pode limitar concorrência, mas consome CPU e memória. Controle adaptativo pode ajustar esse limite, mas exige monitoramento. Compare o benefício líquido com alternativas mais simples. Explore também ramificações como throughput, custo e variabilidade; nenhuma relação é universal.

## Compare e refine

- Explore alternativas materialmente diferentes. Inclua manter a situação atual, simplificar ou combinar abordagens quando forem opções relevantes.
- Compare as alternativas sob as mesmas premissas e critérios. Investigue seus desdobramentos com rigor proporcional, sem aprofundar apenas a opção preferida.
- Identifique trade-offs, reversibilidade, custo de oportunidade e sensibilidade às premissas. Se a escolha mudar conforme o contexto ou os valores, apresente as condições dessa mudança.
- Use as descobertas para corrigir, combinar, restringir, simplificar ou substituir hipóteses. Reabra apenas as conclusões afetadas e suas dependências.
- Considere conclusões anteriores revisáveis. Declare que nova evidência ou mudança de premissa justificaria uma revisão.

## Convirja e sintetize

Interrompa uma ramificação quando novos desdobramentos não alterarem a conclusão, a comparação, a incerteza relevante ou a próxima pergunta útil. Pare também quando a evidência disponível não permitir avanço: registre a lacuna e o que poderia resolvê-la. A falta de dados limita a conclusão; não confirma a hipótese.

Não imponha um número fixo de níveis. Priorize ramificações pelo impacto potencial e pela possibilidade de obter informação útil. Evite recursão infinita, especulação excessiva e complexidade artificial. Retome a exploração apenas quando surgir uma implicação relevante ou nova evidência.

Apresente uma síntese verificável, proporcional ao problema, com:

- O entendimento alcançado e as conclusões justificáveis, inclusive resultados negativos ou inconclusivos.
- As evidências, premissas e relações causais decisivas.
- Os contraexemplos e limites que restringem as hipóteses.
- As alternativas, os impactos sistêmicos e os trade-offs que importam.
- As incertezas restantes e o que poderia mudar a conclusão.

Entregue argumentos, cálculos e evidências necessários para avaliar o resultado. Não apresente um diário de deliberação interna nem liste todos os caminhos descartados. Sugira uma próxima investigação apenas quando ela puder resolver uma incerteza relevante; não acrescente um plano de implementação sem pedido.
