import { TriggerType } from '@/server/shared/enums/workflows/trigger-type.enum';

export type TriggerTargetKind = 'agency' | 'agent' | 'conversation' | 'eval';
export type TriggerEvalAction = 'run_suite' | 'run_regression_suites' | 'consolidate_signals';

export interface TriggerEvalOptions {
  mode?: 'lightweight' | 'sandbox';
  modes?: Array<'lightweight' | 'sandbox'>;
  autoMatchChangedPath?: boolean;
  matchSourceAgency?: boolean;
}

export interface OfficialTriggerPackTriggerDefinition {
  slug: string;
  name: string;
  description: string;
  type: TriggerType;
  active: boolean;
  targetKind: TriggerTargetKind;
  evalAction?: TriggerEvalAction;
  evalSuiteSlug?: string | null;
  evalOptions?: TriggerEvalOptions | null;
  folderPath?: string | null;
  filePattern?: string | null;
  watchForAdditions?: boolean;
  watchForModifications?: boolean;
  cronExpression?: string | null;
  timezone?: string | null;
  idleDuration?: string | null;
  runOnce?: boolean;
  sourceLineRef?: string | null;
}

export interface OfficialTriggerPackDefinition {
  slug: string;
  name: string;
  description: string;
  version: string;
  publisher: string;
  tags: string[];
  publishedAt: string;
  triggers: OfficialTriggerPackTriggerDefinition[];
}

export const LILKA_EVALS_TRIGGER_PACK_SLUG = 'lilka-evals' as const;

export const LILKA_EVALS_TRIGGER_PACK_DEFINITION: OfficialTriggerPackDefinition = {
  slug: LILKA_EVALS_TRIGGER_PACK_SLUG,
  name: 'Lilka Evals',
  description:
    'Pacote oficial opt-in de automações de eval: executa suites lightweight ao alterar skills/agents/lines, regressão noturna, consolidação em idle e auditoria pós-Line.',
  version: '1.0.0',
  publisher: 'Lilka Official',
  tags: ['evals', 'quality', 'regression', 'automation', 'official'],
  publishedAt: '2026-12-30T00:00:00.000Z',
  triggers: [
    {
      slug: 'on-harness-change',
      name: 'Eval lightweight ao alterar harness',
      description:
        'Executa suites lightweight correspondentes quando arquivos em .agents/skills, .agents/agents, .agents/lines, .agents/hooks ou .agents/tools mudam.',
      type: TriggerType.FILE_WATCH,
      active: true,
      targetKind: 'eval',
      evalAction: 'run_suite',
      evalOptions: { mode: 'lightweight', autoMatchChangedPath: true },
      folderPath: '.agents',
      filePattern: '(skills|agents|lines|hooks|tools)/',
      watchForAdditions: true,
      watchForModifications: true,
    },
    {
      slug: 'nightly-regression',
      name: 'Regressão noturna de evals',
      description: 'Executa todas as suites marcadas como regression (lightweight e sandbox) diariamente às 03:00.',
      type: TriggerType.CRON,
      active: true,
      targetKind: 'eval',
      evalAction: 'run_regression_suites',
      evalOptions: { modes: ['lightweight', 'sandbox'] },
      cronExpression: '0 3 * * *',
    },
    {
      slug: 'idle-signal-consolidation',
      name: 'Consolidação de sinais em idle',
      description: 'Consolida sinais pendentes de .agents/evals/signals/ após 30m de inatividade.',
      type: TriggerType.IDLE,
      active: true,
      targetKind: 'eval',
      evalAction: 'consolidate_signals',
      idleDuration: '30m',
    },
    {
      slug: 'post-line-audit',
      name: 'Auditoria pós-Line',
      description: 'Executa suites associadas à Line concluída sem criar task de agente intermediário.',
      type: TriggerType.AGENCY_TASK_COMPLETE,
      active: true,
      targetKind: 'eval',
      evalAction: 'run_suite',
      evalOptions: { matchSourceAgency: true },
    },
  ],
};

export const OFFICIAL_TRIGGER_PACKS: readonly OfficialTriggerPackDefinition[] = [LILKA_EVALS_TRIGGER_PACK_DEFINITION];

export function findOfficialTriggerPack(slug: string): OfficialTriggerPackDefinition | undefined {
  return OFFICIAL_TRIGGER_PACKS.find((pack) => pack.slug === slug);
}
