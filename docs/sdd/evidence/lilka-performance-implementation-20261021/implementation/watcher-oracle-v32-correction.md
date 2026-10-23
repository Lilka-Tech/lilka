# Watcher nativo — correção do oráculo

A rodada V32r1 registrou quatro eventos para duas aliases em uma verificação que misturava `add` e `change`. Os tipos daqueles quatro eventos não foram gravados; sua classificação não é um fato observado. O contrato do adapter admite ambos os tipos por alias, e o teste unitário de coalescência exige 300 ADD + 300 CHANGE para seu burst.

A fixture nativa posterior comprovou dois ADD após criação e dois CHANGE após uma escrita explícita posterior. Três verificações agora exigem ADD exato por alias, validam CHANGE separadamente e preservam exclusão de dependências/caminhos externos, deduplicação, compartilhamento e narrowing do watcher e ausência de eventos após fechamento.

Resultado focado final: sete testes aprovados, artefato `3JfFiM`; revisão independente aprovada. Apenas o teste mudou. A fonte e o pacote V32 permanecem os mesmos; o CI completo é repetido com os novos inputs.
