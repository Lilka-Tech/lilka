import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { DataSource } from 'typeorm';
import {
  AGENCY_FAIL_STEP_NAME,
  AGENCY_FAIL_STEP_ORDER,
  AGENCY_FINAL_STEP_NAME,
  AGENCY_FINAL_STEP_ORDER,
} from '@/server/shared/constants/agency-final-step.constants';
import { isTerminalStepKind } from '@/server/shared/constants/step-kind.constants';
import { serializeDataSourceWrite } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { StepEntity } from '../../domain/entities/step.entity';

@Injectable()
export class AgencyStepOrderMigrationSeed implements OnApplicationBootstrap {
  constructor(
    @InjectPinoLogger(AgencyStepOrderMigrationSeed.name)
    private readonly logger: PinoLogger,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (process.env.LILKA_REPAIR_AGENCY_STEP_ORDER !== '1') {
      this.logger.info('Agency step-order repair is disabled; set LILKA_REPAIR_AGENCY_STEP_ORDER=1 for an explicit one-time repair');
      return;
    }
    const backup = await this.createVerifiedBackup();
    this.logger.warn({ backup }, 'Running explicitly enabled agency step-order repair');
    await serializeDataSourceWrite(this.dataSource, () => this.runRepair());
  }

  async runRepair(): Promise<number> {
    const rows = await this.dataSource.getRepository(StepEntity).find({ select: ['agencyId'] });
    const agencyIds = [...new Set(rows.map((row) => row.agencyId))];
    let updatedAgencies = 0;

    for (const agencyId of agencyIds) {
      try {
        const changed = await this.repairAgency(agencyId);
        if (changed) updatedAgencies += 1;
      } catch (error) {
        this.logger.error({ agencyId, error }, 'Skipped unsafe agency step-order repair');
      }
    }

    if (updatedAgencies > 0) this.logger.info({ updatedAgencies }, 'Repaired legacy agency step ordering');
    return updatedAgencies;
  }

  async repairAgency(agencyId: UUID): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(StepEntity);
      const steps = await repository.find({ where: { agencyId } });
      const recognizedKind = (step: StepEntity) => {
        const name = step.name.trim().toLowerCase();
        if (step.stepKind === 'final' || name === AGENCY_FINAL_STEP_NAME.toLowerCase()) return 'final' as const;
        if (step.stepKind === 'fail' || name === AGENCY_FAIL_STEP_NAME.toLowerCase()) return 'fail' as const;
        return step.stepKind;
      };
      const terminals = steps.filter((step) => isTerminalStepKind(recognizedKind(step)));
      if (terminals.some((step) => step.parentId != null)) throw new Error('terminal step has a parent');
      if (terminals.filter((step) => recognizedKind(step) === 'final').length > 1)
        throw new Error('duplicate final steps must be converged through AgencyFinalStepService first');
      if (terminals.filter((step) => recognizedKind(step) === 'fail').length > 1)
        throw new Error('duplicate fail steps must be converged through AgencyFinalStepService first');

      const desired = new Map<string, { order: number; stepKind: StepEntity['stepKind'] }>();
      const executableGroups = new Map<string, StepEntity[]>();
      for (const step of steps) {
        const kind = recognizedKind(step);
        if (kind === 'final') desired.set(step.id, { order: AGENCY_FINAL_STEP_ORDER, stepKind: 'final' });
        else if (kind === 'fail') desired.set(step.id, { order: AGENCY_FAIL_STEP_ORDER, stepKind: 'fail' });
        else {
          const key = step.parentId ?? '__root__';
          executableGroups.set(key, [...(executableGroups.get(key) ?? []), step]);
        }
      }
      for (const group of executableGroups.values()) {
        group.sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
        group.forEach((step, order) => {
          desired.set(step.id, { order, stepKind: step.stepKind });
        });
      }

      const updates = steps.filter((step) => {
        const target = desired.get(step.id);
        return target && (step.order !== target.order || step.stepKind !== target.stepKind);
      });
      for (const step of updates) {
        const target = desired.get(step.id);
        if (target) await repository.update(step.id, target);
      }
      return updates.length > 0;
    });
  }

  private async createVerifiedBackup(): Promise<{ path: string; sha256: string; size: number }> {
    const database = this.dataSource.options.database;
    if (this.dataSource.options.type !== 'sqlite' || typeof database !== 'string' || database === ':memory:') {
      throw new Error('Agency step-order repair requires a file-backed SQLite database so a verified backup can be created');
    }
    const backupPath = `${database}.pre-agency-step-order-${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;
    const escaped = backupPath.replace(/'/g, "''");
    await this.dataSource.query(`VACUUM INTO '${escaped}'`);
    const backupStat = await stat(backupPath);
    if (backupStat.size === 0) throw new Error(`SQLite backup is empty: ${backupPath}`);
    const sha256 = createHash('sha256')
      .update(await readFile(backupPath))
      .digest('hex');
    return { path: backupPath, sha256, size: backupStat.size };
  }
}
