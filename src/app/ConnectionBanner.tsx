import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CloudUpload, WifiOff } from 'lucide-react';
import { useOnline } from '@/lib/online';
import { useOutbox } from '@/lib/outbox';
import { isOfflineEnabled } from '@/lib/offline-store';

function formatSavedAt(ms: number): string {
  const d = new Date(ms);
  const date = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short' }).format(d);
  const time = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return `${date}, ${time}`;
}

/** Estado de conexión y de la cola de movimientos pendientes. */
export function ConnectionBanner() {
  const online = useOnline();
  const outbox = useOutbox();
  const qc = useQueryClient();
  const pending = outbox.filter((p) => p.status === 'pending').length;
  const failed = outbox.filter((p) => p.status === 'failed').length;

  // Momento de los datos más recientes que se están mostrando.
  const savedAt = qc
    .getQueryCache()
    .findAll({ queryKey: ['dashboard'] })
    .reduce((max, q) => Math.max(max, q.state.dataUpdatedAt), 0);

  return (
    <>
      {!online && (
        <div className="flex items-start justify-center gap-2 bg-warning-soft px-4 py-2 text-sm font-medium text-warning" role="status">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            Sin conexión{savedAt ? `. Datos guardados del ${formatSavedAt(savedAt)}` : ''}.
            {isOfflineEnabled() ? ' Los gastos que registres se enviarán al reconectar.' : ''}
          </span>
        </div>
      )}
      {pending > 0 && (
        <Link
          to="/movimientos"
          className="flex items-center justify-center gap-2 bg-accent px-4 py-2 text-sm font-medium text-accent-foreground"
          aria-live="polite"
        >
          <CloudUpload className="h-4 w-4 shrink-0" aria-hidden />
          {pending === 1 ? '1 movimiento por sincronizar' : `${pending} movimientos por sincronizar`}
          {online ? ' · enviando…' : ''}
        </Link>
      )}
      {failed > 0 && (
        <Link to="/movimientos" className="flex items-center justify-center gap-2 bg-danger-soft px-4 py-2 text-sm font-medium text-danger" aria-live="assertive">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          {failed === 1 ? '1 movimiento no se pudo guardar' : `${failed} movimientos no se pudieron guardar`}. Revisar
        </Link>
      )}
    </>
  );
}
