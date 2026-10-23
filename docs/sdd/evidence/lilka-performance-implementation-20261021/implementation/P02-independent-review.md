# P02 revisão independente e integração de stdio

Revisados `acp-diagnostic-buffer.ts`, `acp-stream.adapter.ts` e `acp-live-connection.type.ts` após a alteração do root. Nenhuma classe P02 foi alterada por este revisor.

Achado durante revisão: redaction stateless aplicada separadamente aos drains incrementais deixava partes de um token sintético separadas entre turnos aparecerem nos logs. Reprodução: juntar dois drains redigidos reconstruía `sk-abcdefghijklmnop`, embora o valor inteiro fosse redigido. Root corrigiu: logs normais/isolados e diagnóstico de discovery/setup agora registram apenas metadados de stderr. O teste real cobre o token dividido sem imprimir os fragmentos nos warns.

Integração pelo `AcpStreamAdapter` e `AcpProcessManager` reais, processo fixture local com stdin/stdout/stderr reais, mesma conexão: primeiro turno consome 1.048.576 bytes; segundo acrescenta13bytes; terceiro permanece quieto. Gate H01 com egress negado, env/root exclusivos e cleanup verificado.

Resultado observado:

- Primeira retenção:65.536bytes; descartados983.040bytes; total1.048.576.
- Segundo drain:13bytes novos; descartados0; total1.048.589.
- Turno quieto:0novos warns; drain null.
- Nenhum conteúdo stderr bruto, fragmento do token fake ou marcador Unicode aparece no warn.
- Texto final dos três turnos preservado; conexão reutilizada; tail abaixo ou igual ao teto.
- Spec dedicada:1pass,0fail,16assertions,804ms (caso39,78ms).

Artefatos: `P02-real-stdio.log` e `P02-real-stdio-harness.json`.

A suite antiga inteira de `acp-stream.adapter` sob H01 apresentou68pass,1skip,2fail antes da correção test-only do path relativo ao cwd. Um failure era o caminho `process.cwd()/test/shared` incompatível com cwd privado; corrigido para URL absoluta a partir do módulo. O outro é um teste de sandbox de terminal nativo aninhado sob sandbox H01, sem conseguir criar seu arquivo de prova. Esse gate nativo permanece separado/inconclusivo; o pass da spec dedicada não o substitui nem o mascara. A spec P02 não anuncia capabilities de terminal/fs e não pretende validar comportamento nativo adicional.

Após a correção metadata-only, não identifiquei outro defeito material no escopo P02 revisado. Esta conclusão não é auditoria geral de segurança de todas mensagens de erro/protocolos de ACP.

Revalidação após mudança final para ring prealocado: revisão de cursor/size, append maior/igual ao teto, wrap parcial e materialização do tail em snapshot/drain não encontrou defeito material. `storage.set` copia somente os bytes retidos da entrada; não mantém backing buffer do subprocesso. Ensaio de stdio repetido sob H01 manteve exatamente os mesmos contadores e ausência de relog/raw stderr:1pass,0fail,16assertions,696ms(caso38,88ms). Artefatos P02 acima atualizados para este run final.
