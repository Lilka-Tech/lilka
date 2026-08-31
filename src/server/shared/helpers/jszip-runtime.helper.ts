import { lazyModule } from './lazy-module.helper';

export const loadJsZip = lazyModule(async () => (await import('jszip')).default);
