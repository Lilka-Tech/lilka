# @lilka/cloud-sdk

Configure `LILKA_API_KEY` fora do código e use `LilkaCloudClient` para criar, consultar, cancelar e aguardar runs. Callbacks devem ser validados com `verifyLilkaCallback` usando o raw body, timestamp e segredo do endpoint.

O pacote segue SemVer e cobre apenas a API pública `/v1`; breaking changes exigem uma nova major.
