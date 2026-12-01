import { A2uiMessageSchema } from '@a2ui/web_core/v0_9';
import { Injectable } from '@nestjs/common';
import type { A2uiWireMessage } from '@/server/shared/a2ui/parse-wire-message';
import { looksLikeA2uiMessage } from '@/server/shared/a2ui/parse-wire-message';

export type A2uiValidationOutcome = { ok: true; message: A2uiWireMessage } | { ok: false; error: string; details?: string };

@Injectable()
export class A2uiMessageValidationService {
  validateWireMessage(raw: unknown): A2uiValidationOutcome {
    if (!looksLikeA2uiMessage(raw)) {
      return { ok: false, error: 'not_a2ui_message' };
    }
    const parsed = A2uiMessageSchema.safeParse(raw);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
      return { ok: false, error: 'schema_validation_failed', details };
    }
    return { ok: true, message: parsed.data as A2uiWireMessage };
  }
}
