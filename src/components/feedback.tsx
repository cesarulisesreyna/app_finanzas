import * as Dialog from '@radix-ui/react-dialog';
import { CheckCircle2, AlertTriangle, X } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from './ui/button';
import { cn } from '@/lib/utils';

// ─── Toasts ────────────────────────────────────────────────────────────────

interface Toast {
  id: number;
  tone: 'success' | 'error';
  message: string;
  action?: { label: string; onClick: () => void };
}

interface FeedbackApi {
  toast: (message: string, opts?: { tone?: Toast['tone']; action?: Toast['action'] }) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
}

interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  danger?: boolean;
}

const FeedbackContext = createContext<FeedbackApi | null>(null);

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const toast = useCallback<FeedbackApi['toast']>(
    (message, opts) => {
      const id = nextId.current++;
      setToasts((t) => [...t.slice(-2), { id, message, tone: opts?.tone ?? 'success', action: opts?.action }]);
      setTimeout(() => dismiss(id), opts?.action ? 8_000 : 4_000);
    },
    [dismiss],
  );

  const confirm = useCallback<FeedbackApi['confirm']>(
    (opts) => new Promise<boolean>((resolve) => setConfirmState({ ...opts, resolve })),
    [],
  );

  const close = (value: boolean) => {
    confirmState?.resolve(value);
    setConfirmState(null);
  };

  const value = useMemo(() => ({ toast, confirm }), [toast, confirm]);

  return (
    <FeedbackContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6"
        aria-live="polite"
        role="status"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cn(
              'pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl border px-4 py-3 shadow-lg',
              t.tone === 'success' ? 'border-success/30 bg-card' : 'border-danger/40 bg-danger-soft',
            )}
          >
            {t.tone === 'success' ? (
              <CheckCircle2 className="h-5 w-5 shrink-0 text-success" aria-hidden />
            ) : (
              <AlertTriangle className="h-5 w-5 shrink-0 text-danger" aria-hidden />
            )}
            <p className="flex-1 text-sm font-medium">{t.message}</p>
            {t.action && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  t.action?.onClick();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </Button>
            )}
            <button className="rounded-full p-1 text-muted-foreground" onClick={() => dismiss(t.id)} aria-label="Cerrar aviso">
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      <Dialog.Root open={confirmState !== null} onOpenChange={(o) => !o && close(false)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/50" />
          <Dialog.Content
            role="alertdialog"
            className="fixed top-1/2 left-1/2 z-[80] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-border bg-card p-5 shadow-2xl"
          >
            <Dialog.Title className="text-lg font-bold">{confirmState?.title}</Dialog.Title>
            <Dialog.Description className="mt-1 text-sm text-muted-foreground">
              {confirmState?.description ?? '¿Deseas continuar?'}
            </Dialog.Description>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => close(false)}>
                Cancelar
              </Button>
              <Button variant={confirmState?.danger ? 'danger' : 'default'} onClick={() => close(true)}>
                {confirmState?.confirmLabel ?? 'Confirmar'}
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </FeedbackContext.Provider>
  );
}

export function useFeedback(): FeedbackApi {
  const ctx = useContext(FeedbackContext);
  if (!ctx) throw new Error('useFeedback fuera de FeedbackProvider');
  return ctx;
}
