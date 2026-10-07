import { redactSecrets } from './log-redaction.helper';

const SECRET_ASSIGNMENT = /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|client[_-]?secret)\s*[=:]\s*["']?[^\s"',;]{8,}/iu;
const PRIVATE_KEY = /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/u;
const AWS_ACCESS_KEY = /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/u;
const CREDENTIAL_FIELDS = /^(?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|client[_-]?secret|private[_-]?key|authorization|credential)$/iu;

/** A deterministic gate for recognizable credentials, not a promise to detect
 * arbitrary secrets. Never include the offending payload in an error or log. */
export function assertSafeLearningPayload(value: unknown): void {
  const inspect = (item: unknown): void => {
    if (typeof item === 'string') {
      if (redactSecrets(item) !== item || SECRET_ASSIGNMENT.test(item) || PRIVATE_KEY.test(item) || AWS_ACCESS_KEY.test(item))
        throw new Error('LEARNING_CONTAINS_RECOGNIZED_SECRET');
    } else if (Array.isArray(item)) item.forEach(inspect);
    else if (item && typeof item === 'object') {
      for (const [key, field] of Object.entries(item)) {
        if (CREDENTIAL_FIELDS.test(key) && typeof field === 'string' && field.trim()) throw new Error('LEARNING_CONTAINS_RECOGNIZED_SECRET');
        inspect(field);
      }
    }
  };
  inspect(value);
}
