import type { DataSource } from 'typeorm';
import { CurationBatchEntity } from '../entities/curation-batch.entity';
import type { HistorySettingEntity } from '../entities/history-setting.entity';
import { hasReassessmentResumeConsent } from '../reassessment-resume-consent';

/** Read-only bounded selection. Execution still reauthorizes every source. */
export async function scheduledReassessment(db: DataSource, setting: HistorySettingEntity, personal: HistorySettingEntity) {
  if (personal.principalId !== setting.principalId) return null;
  const candidates = await db
    .getRepository(CurationBatchEntity)
    .createQueryBuilder('batch')
    .where('batch.state = :state AND batch.purpose = :purpose', { state: 'pending', purpose: 'memory' })
    .andWhere('batch.reassessmentResumeConsent IS NOT NULL')
    .andWhere("json_extract(batch.authority, '$.principalId') = :principal", { principal: setting.principalId })
    .andWhere("json_extract(batch.authority, '$.target.type') = :type AND json_extract(batch.authority, '$.target.id') = :id", {
      type: setting.scopeType,
      id: setting.scopeId,
    })
    .andWhere("json_extract(batch.authority, '$.policyVersion') = :policy AND json_extract(batch.authority, '$.capturePolicyVersion') = :capture", {
      policy: setting.version,
      capture: personal.version,
    })
    // Eliminate obsolete grants before LIMIT; filtering only after hydration
    // lets a stale prefix permanently hide newer, still-authorized batches.
    .andWhere("json_extract(batch.reassessmentResumeConsent, '$.version') = 1")
    .andWhere("json_extract(batch.reassessmentResumeConsent, '$.principalId') = :principal")
    .andWhere("json_extract(batch.reassessmentResumeConsent, '$.batchId') = batch.id AND json_extract(batch.authority, '$.batchId') = batch.id")
    .andWhere("json_extract(batch.reassessmentResumeConsent, '$.batchKey') = batch.batchKey")
    .andWhere(
      "json_extract(batch.reassessmentResumeConsent, '$.policyVersion') = :policy AND json_extract(batch.reassessmentResumeConsent, '$.capturePolicyVersion') = :capture",
    )
    .andWhere("json_type(batch.authority, '$.reassessment') = 'object'")
    .andWhere(
      `(NOT EXISTS (SELECT 1 FROM json_each(batch.sources) source WHERE json_extract(source.value, '$.kind') = 'computer-history')
      OR (:captureEnabled = 1 AND json_extract(batch.authority, '$.deviceId') = :device))`,
      { captureEnabled: personal.policy.enabled ? 1 : 0, device: personal.deviceId },
    )
    .orderBy('batch.createdAt', 'ASC')
    .addOrderBy('batch.id', 'ASC')
    .take(100)
    .getMany();
  return (
    candidates.find(
      (batch) =>
        hasReassessmentResumeConsent(batch, setting.principalId) &&
        (!batch.sources.some((source) => source.kind === 'computer-history') || (personal.policy.enabled && batch.authority.deviceId === personal.deviceId)),
    ) ?? null
  );
}
