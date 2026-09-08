import { z } from 'zod';
import { HARNESS_REF_TYPES, parseHarnessRef } from '../helpers/harness-ref.helper';

/** Compatibility identities for immutable events emitted before durable refs were used. */
export const HarnessReferenceAliasesSchema = z.record(z.string().max(512), z.string().max(512)).superRefine((aliases, context) => {
  if (Object.keys(aliases).length > 10_000) context.addIssue({ code: 'custom', message: 'Too many Harness reference aliases' });
  for (const [from, to] of Object.entries(aliases)) {
    try {
      const source = parseHarnessRef(from);
      // Canonical snapshot refs may be opaque, and older comments use
      // `comment:` while their durable mapping type is `task-comment`.
      const namespace = to.slice(0, to.indexOf(':'));
      const targetType = namespace === 'comment' ? 'task-comment' : HARNESS_REF_TYPES.find((type) => type === namespace);
      if (!to.trim() || !z.uuid().safeParse(source.id).success || (targetType && source.type !== targetType) || from === to || Object.hasOwn(aliases, to)) {
        throw new Error('Invalid alias');
      }
    } catch {
      context.addIssue({ code: 'custom', path: [from], message: 'Harness aliases must map a legacy UUID to a direct reference of the same type' });
    }
  }
});
