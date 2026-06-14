export function StreamingIndicator() {
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding: '8px 12px',
        color: 'var(--lk-fg-3)',
        fontSize: 12,
      }}
      role="status"
      aria-live="polite"
      aria-label="Resposta em andamento"
    >
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: 9999,
          background: 'var(--lk-fg-3)',
          display: 'inline-block',
          animation: 'typing-bounce 1.4s infinite ease-in-out both',
        }}
        aria-hidden="true"
      />
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: 9999,
          background: 'var(--lk-fg-3)',
          display: 'inline-block',
          animation: 'typing-bounce 1.4s infinite ease-in-out both',
          animationDelay: '150ms',
        }}
        aria-hidden="true"
      />
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: 9999,
          background: 'var(--lk-fg-3)',
          display: 'inline-block',
          animation: 'typing-bounce 1.4s infinite ease-in-out both',
          animationDelay: '300ms',
        }}
        aria-hidden="true"
      />
      <span style={{ marginLeft: 4 }}>Gerando resposta…</span>
    </div>
  );
}