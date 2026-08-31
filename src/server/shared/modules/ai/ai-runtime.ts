import { lazyModule } from '@/server/shared/helpers/lazy-module.helper';

export const loadAiRuntime = lazyModule(() => import('ai'));
