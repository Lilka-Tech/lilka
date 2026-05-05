const fs = require('fs');

const files = [
  'test/e2e/lilka/models.e2e.test.ts',
  'test/integration/server/lilka/models/models.integration.test.ts',
  'test/integration/server/lilka/agents/agents.integration.test.ts',
  'test/integration/server/lilka/agents/agents.router.integration.test.ts',
];

for (const file of files) {
  let content = fs.readFileSync(file, 'utf-8');
  content = content.replace(/providerService = app\.get\(ProviderService\);/g, 'createProvider = app.get(CreateProviderUseCase);');
  content = content.replace(/providerService\.createProvider/g, 'createProvider.execute');
  content = content.replace(/const providerService = app\.get\(ProviderService\);/g, 'const createProvider = app.get(CreateProviderUseCase);');
  fs.writeFileSync(file, content);
}
