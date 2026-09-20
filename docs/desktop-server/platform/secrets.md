# Cache local de secrets

`src/server/lilka/secrets` contém o cache local cifrado de secrets de projeto e a verificação de vínculo com o Cloud. `LocalSecretCacheService` usa `SafeStoragePort`, implementado por `ElectronSafeStorageAdapter`, para proteger valores em repouso. `LinkVerificationService` controla a validade do vínculo.

O cliente Cloud fica atrás de `CloudSecretClientPort`. A configuração padrão `UnconfiguredCloudSecretClient` falha explicitamente enquanto não há integração concreta; ela não fornece valores fictícios. A gestão Cloud e suas permissões ficam em `src/server/api/projects`, com o vault em `src/server/api/cloud`. Testes unitários exercitam cifragem, expiração e negação; não equivalem a uma sincronização Cloud autenticada.
