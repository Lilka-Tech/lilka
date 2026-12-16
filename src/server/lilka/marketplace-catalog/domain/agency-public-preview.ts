import { z } from 'zod';

export const LinePublicPreviewSchema = z.object({
  objective: z.string().nullable(),
  input: z.string().nullable(),
  output: z.string().nullable(),
  outputFormat: z.string().nullable(),
  example: z.object({ input: z.string(), output: z.string() }).nullable(),
  roles: z.array(z.string()),
  requirements: z.array(z.string()),
  steps: z.array(
    z.object({
      name: z.string(),
      description: z.string().nullable(),
      role: z.string().nullable(),
      order: z.number(),
      parent: z.string().nullable(),
      next: z.array(z.string()),
      returnsTo: z.string().nullable(),
    }),
  ),
  truncated: z.boolean(),
});
export type LinePublicPreview = z.infer<typeof LinePublicPreviewSchema>;
export const AgencyPublicPreviewSchema = LinePublicPreviewSchema;
export type AgencyPublicPreview = LinePublicPreview;

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 2000) : null);
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const names = (value: unknown): string[] =>
  array(value)
    .flatMap((item) => (text(item) ? [text(item)!] : []))
    .slice(0, 100);

/** Allowlist only: never return system prompts, credentials, commands or package bodies. */
export function linePublicPreview(packageJson: Record<string, unknown>): LinePublicPreview {
  if (packageJson.type !== 'line') throw new Error('O pacote selecionado não é uma line.');
  const line = record(packageJson.line);
  const metadata = record(line.publicPreview);
  const example = record(metadata.example);
  const agents = array(packageJson.agents).map(record);
  const steps: LinePublicPreview['steps'] = [];
  let truncated = false;
  const visit = (items: unknown[], parent: string | null, depth: number) => {
    if (depth > 4) {
      truncated = items.length > 0 || truncated;
      return;
    }
    const ordered = items
      .map((value, index) => ({ value, index, order: typeof record(value).order === 'number' ? Number(record(value).order) : index }))
      .sort((left, right) => left.order - right.order || left.index - right.index);
    for (const { index, value } of ordered) {
      if (steps.length >= 100) {
        truncated = true;
        return;
      }
      const step = record(value);
      const name = text(step.name);
      if (!name) continue;
      steps.push({
        name,
        description: text(step.description),
        role: text(step.agentRef),
        order: typeof step.order === 'number' && Number.isFinite(step.order) ? step.order : index,
        parent: text(step.parentRef) ?? parent,
        next: names(step.nextStepRefs),
        returnsTo: text(step.returnToStepRef),
      });
      visit(array(step.parallelChildren), name, depth + 1);
      const subLine = record(step.subLine);
      visit(array(subLine.steps), text(subLine.name) ?? name, depth + 1);
    }
  };
  visit(array(line.steps), null, 0);
  return {
    objective: text(metadata.objective) ?? text(line.description),
    input: text(metadata.input),
    output: text(metadata.output),
    outputFormat: text(line.outputFormat),
    example: text(example.input) && text(example.output) ? { input: text(example.input)!, output: text(example.output)! } : null,
    roles: [...new Set(agents.flatMap((agent) => (text(agent.name) ? [text(agent.name)!] : [])))],
    requirements: [
      ...new Set(agents.flatMap((agent) => [...names(agent.toolRefs), ...names(agent.skillRefs), ...(text(agent.modelRef) ? [text(agent.modelRef)!] : [])])),
    ],
    steps,
    truncated,
  };
}

export const agencyPublicPreview = linePublicPreview;
