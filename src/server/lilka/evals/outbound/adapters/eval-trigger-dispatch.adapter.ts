import { basename } from 'node:path';
import { Injectable, Logger, type OnModuleInit, Optional } from '@nestjs/common';
import {
  type EvalTriggerDispatchContext,
  EvalTriggerDispatchContract,
  EvalTriggerDispatchRegistry,
} from '@/server/lilka/triggers/domain/contracts/eval-trigger-dispatch.contract';
import type { TriggerEntity } from '@/server/lilka/triggers/domain/entities/trigger.entity';
import type { TriggerEvalOptions } from '@/server/lilka/triggers/outbound/catalog/official-trigger-packs.catalog';
import { EvalRunMode } from '@/server/shared/enums/evals/eval-run-mode.enum';
import { DotAgentsEvalSuiteStoreService } from '../../domain/services/dotagents-eval-suite-store.service';
import { EvalRunnerService } from '../../domain/services/eval-runner.service';
import { EvalSignalService } from '../../domain/services/eval-signal.service';

function parseEvalOptions(raw: string | null | undefined): TriggerEvalOptions {
  if (!raw?.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as TriggerEvalOptions) : {};
  } catch {
    return {};
  }
}

@Injectable()
export class EvalTriggerDispatchAdapter extends EvalTriggerDispatchContract implements OnModuleInit {
  private readonly logger = new Logger(EvalTriggerDispatchAdapter.name);

  constructor(
    private readonly suiteStore: DotAgentsEvalSuiteStoreService,
    private readonly runner: EvalRunnerService,
    @Optional() private readonly signalService?: EvalSignalService,
    @Optional() private readonly registry?: EvalTriggerDispatchRegistry,
  ) {
    super();
  }

  onModuleInit(): void {
    this.registry?.register(this);
  }

  async dispatch(input: { trigger: TriggerEntity; projectId: string; context?: EvalTriggerDispatchContext }): Promise<void> {
    const { trigger, projectId, context } = input;
    const action = trigger.evalAction;
    if (!action) {
      this.logger.warn(`Eval trigger ${trigger.id} has no evalAction configured`);
      return;
    }
    const options = parseEvalOptions(trigger.evalOptionsJson);
    const triggeredBy = `trigger:${trigger.packSlug ? `${trigger.packSlug}/` : ''}${trigger.packTriggerSlug ?? trigger.id}`;

    if (action === 'consolidate_signals') {
      const combined = this.signalService ? await this.signalService.listCombinedSignals({ projectId }) : [];
      this.logger.log(`Eval trigger ${triggeredBy} consolidated ${combined.length} signal(s) for project ${projectId}`);
      return;
    }

    const allSuites = await this.suiteStore.listSuites({ projectId });
    if (allSuites.length === 0) {
      this.logger.debug(`Eval trigger ${triggeredBy} skipped: no eval suites configured in project ${projectId}`);
      return;
    }

    if (action === 'run_regression_suites') {
      const regressionSuites = allSuites.filter((suite) => suite.suite.kind === 'regression');
      for (const loaded of regressionSuites) {
        await this.runner.runSuite({
          suiteSlug: loaded.slug,
          scope: loaded.scope,
          projectId,
          modeOverride: options.mode ? (options.mode as EvalRunMode) : undefined,
          triggeredBy,
        });
      }
      return;
    }

    if (trigger.evalSuiteSlug) {
      await this.runner.runSuite({
        suiteSlug: trigger.evalSuiteSlug,
        projectId,
        modeOverride: options.mode ? (options.mode as EvalRunMode) : undefined,
        triggeredBy,
      });
      return;
    }

    const matched = allSuites.filter((loaded) => {
      if (options.autoMatchChangedPath && context?.filePath) {
        const normalized = context.filePath.replaceAll('\\', '/');
        const folderBase = basename(normalized);
        const ref = loaded.suite.targetRef.toLowerCase();
        return normalized.toLowerCase().includes(loaded.slug.toLowerCase()) || (folderBase.length > 0 && ref.includes(folderBase.toLowerCase()));
      }
      if (options.matchSourceAgency && context?.sourceAgencyId) {
        return loaded.suite.targetType === 'agency' && loaded.suite.targetRef.includes(context.sourceAgencyId);
      }
      return true;
    });

    const targets = matched.length > 0 ? matched : options.autoMatchChangedPath || options.matchSourceAgency ? [] : allSuites;
    for (const loaded of targets) {
      await this.runner.runSuite({
        suiteSlug: loaded.slug,
        scope: loaded.scope,
        projectId,
        modeOverride: options.mode ? (options.mode as EvalRunMode) : undefined,
        triggeredBy,
      });
    }
  }
}
