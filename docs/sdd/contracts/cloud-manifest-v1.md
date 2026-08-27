# Cloud Manifest v1

`schemaVersion: 1` torna um pacote explicitamente elegível ao preflight cloud. Pacotes locais sem manifesto continuam importáveis, mas nunca recebem compatibilidade cloud implicitamente.

Campos permitidos:

- `runtime`: runtime `lilka`, versão e entrypoint relativo ao pacote;
- `target`: `agent` ou `agency` e o identificador capturado pelo snapshot;
- `tools` e `secrets`: somente identificadores ou nomes lógicos, nunca valores;
- `network.allowHosts`: destinos HTTPS explicitamente permitidos;
- `filesystem`: escrita efêmera e limite em bytes;
- `limits`: duração, memória e CPU.

Campos desconhecidos são rejeitados. Os defaults são deny-by-default: sem hosts, sem filesystem gravável e sem secrets/tools implícitos. O snapshot canônico inclui provenance, target, steps, prompts, skills, schemas de tools e requisitos de modelo. Seu digest SHA-256 identifica exatamente o conteúdo executado.

O schema TypeScript executável está em `src/server/api/cloud/domain/cloud-manifest.ts`; publicação e validação passam obrigatoriamente por `CloudArtifactPublishingService`.
