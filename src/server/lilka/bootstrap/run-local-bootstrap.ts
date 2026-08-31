import { CreateNestAppHelper } from '@/server/shared/helpers/create-nest-app.helper';
import { AppModule } from '../app.module';

async function main() {
  const app = await CreateNestAppHelper.create(AppModule);
  await app.init();
  await app.close();
  console.log('Lilka local bootstrap completed successfully.');
}

main().catch((error) => {
  console.error('Lilka local bootstrap failed:', error);
  process.exit(1);
});
