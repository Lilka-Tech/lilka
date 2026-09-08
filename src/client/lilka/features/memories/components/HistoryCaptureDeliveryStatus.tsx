export function HistoryCaptureDeliveryStatus({ failed }: { failed: boolean }) {
  return failed ? (
    <p role="status" style={{ fontSize: 12 }}>
      Não foi possível registrar ou entregar o estado da captura. Diagnósticos já salvos serão reenviados quando possível; isso não confirma interrupção da
      captura nem entrega das evidências.
    </p>
  ) : null;
}
