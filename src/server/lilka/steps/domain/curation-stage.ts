import { z } from 'zod';

/** Explicit execution capability, never inferred from a step name or prompt. */
export const CurationStageSchema = z.enum(['classify', 'operational', 'investigative', 'summary', 'chronicle']);
export type CurationStage = z.infer<typeof CurationStageSchema>;

export function curationStageTools(stage: CurationStage): ReadonlySet<string> {
  const common = ['read_trigger_source', 'send_task'];
  const operational = ['list_operational_memory_tools', 'read_operational_memory'];
  const investigative = ['list_investigative_memory_tools', 'read_investigative_memory'];
  switch (stage) {
    case 'classify':
      return new Set([...common, 'read_curation_sources', ...operational, ...investigative]);
    case 'operational':
      return new Set([...common, 'read_curation_sources', ...operational, 'write_operational_memory']);
    case 'investigative':
      return new Set([...common, 'read_curation_sources', ...investigative, 'write_investigative_memory']);
    case 'summary':
      return new Set(common);
    case 'chronicle':
      return new Set([...common, 'read_curation_sources', 'read_previous_chronicle', 'publish_chronicle']);
  }
}
