/** Local IPC credentials and captured payloads must never enter ordinary logs. */
export const localHttpLogRedaction = {
  paths: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-lilka-history-token"]', 'req.body'],
  censor: '[REDACTED]',
};
