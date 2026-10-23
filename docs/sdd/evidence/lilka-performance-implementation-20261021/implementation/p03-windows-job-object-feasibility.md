# P03 Windows Job Objects — viabilidade local e gate real

## Estado observado no repositório

- `acp-process-manager.adapter.ts` usa child_process.spawn com pipes e windowsHide; instala OwnedAcpProcessTree somente quando platform não é win32. O tracker atual é POSIX e lê identidade/process group. Não há Job Object implementado.
- Existe infraestrutura nativa Rust/N-API em `src/infrastructure/native/harness-fs/`, com napi6 e build/empacotamento em `src/infrastructure/tooling/build-harness-fs.ts`. O loader atual só expõe filesystem e portable lock. Cargo.lock contém windows-sys transitivo; Cargo.toml não declara uma camada de ownership de processos Windows.
- O build script já escolhe DLL para Windows e materializa harness-fs.node, mas isso não oferece uma API de spawn suspenso/pipes/ownership. A interface atual ChildProcess do adapter não pode ser substituída por um PID sem manter os contratos de streams, erros e confirmação de exit.
- A sessão local é Darwin. Rust lista o target x86_64-pc-windows-msvc instalado; os comandos consultados clang-cl/lld-link/wine/qemu não estavam no PATH. Target instalado não comprova SDK/linker, execução Windows nem validação de Job Objects.
- `.github/workflows/desktop-release.yml` contém matrix windows-latest x64 e setup native=true. Isso é uma rota de build configurada, não prova de runner Windows acessível agora nem de contratos P03 executados. Não foi disparado workflow ou consultado estado remoto. Os workflows locais de CI/test-suite consultados usam Ubuntu.

## Menor fatia segura proposta

Reutilizar a infraestrutura de build/distribuição nativa, criando um módulo de ownership de processos separado do domínio de filesystem. Antes de escolher a interface, validar no Windows SDK a sequência de criação suspensa, associação ao Job antes de executar o primeiro código e retomada, além de pipes, handles herdáveis e fechamento em erro. Essa sequência precisa ser atômica em relação à primeira execução do ACP: anexar o Job depois de child_process.spawn deixa uma janela que não fecha o requisito.

O contrato nativo deve retornar ownership/streams utilizáveis pelo adapter, manter o Job e as identidades necessários até confirmação real de exit e abortar sem publicar o processo se a associação falhar. Precisa tratar falha parcial de spawn/assign/resume, encerramento do proprietário, descendants/netos e limitações do Job herdado do runner. Um broker nativo auxiliar pode reduzir a ponte de pipes, mas seu próprio exit ou fechamento de handle não pode ser tratado automaticamente como prova de que todos os membros já encerraram; esse handshake e a ownership dos handles precisam de projeto e teste. Não usar taskkill/PID ou anexação tardia como equivalente silencioso.

Não há evidência local suficiente para implementar um shim seguro ou afirmar que uma simples extensão do addon atual resolve todos esses contratos. É viável preparar desenho, wrappers tipados e fixtures locais, mas a implementação deve ser feita com API/SDK revisados e testada no Windows antes de habilitar a branch de produto.

## Aceite mínimo no runner Windows

Build nativo e bundle por receipt; fixture filho→neto com criação imediata, resistência/cancel/deadline, falha de associação/retomada, crash do proprietário, stdio real e contador global liberado somente após exit confirmado. Uma sentinela fora do Job deve permanecer viva. Confirmar membros do Job e cleanup zero, com PID/start/handle em vez de PID isolado. Executar também em host/CI que já use Job, recusando explicitamente configuração incompatível. Teste mock e cross-compilation em Darwin não fecham esse gate.

A rota windows-latest existente pode hospedar uma lane de testes autorizada, sem executar o fluxo de publicação/signing de release só para investigar. A disponibilidade dessa execução ainda precisa ser verificada. Até esses passos, P03 Windows é lacuna de implementação e gate de plataforma aberto, não tarefa concluída aguardando apenas hardware.
