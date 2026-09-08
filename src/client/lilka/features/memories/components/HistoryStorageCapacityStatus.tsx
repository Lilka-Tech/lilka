export function HistoryStorageCapacityStatus({ bytes, maxBytes }: { bytes?: number; maxBytes: number }) {
  if (bytes === undefined || bytes <= maxBytes) return null;
  return (
    <p role="status" style={{ fontSize: 12 }}>
      Uso observado acima do limite em {(bytes - maxBytes).toLocaleString()} bytes. Novas gravações do servidor tentam liberar fontes antigas; se não houver
      espaço suficiente, a entrega fica pendente. Arquivos não indexados e filas locais também ocupam espaço. Reduzir a fila ou expirar fontes não exclui
      memórias derivadas.
    </p>
  );
}
