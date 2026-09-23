import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '@/components/ui/button';

/**
 * Registra el service worker en la raíz de la app (con o sin sesión) y
 * ofrece la actualización sin pantalla en blanco: la nueva versión espera a
 * que el usuario acepte; entonces se activa y la página se recarga.
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({ immediate: true });
  if (!needRefresh) return null;
  return (
    <div
      className="pt-safe fixed inset-x-0 top-0 z-[90] flex items-center justify-center gap-3 bg-accent px-4 py-2 text-sm text-accent-foreground shadow"
      role="status"
    >
      Hay una nueva versión disponible.
      <Button size="sm" onClick={() => updateServiceWorker(true)}>
        Actualizar
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setNeedRefresh(false)}>
        Después
      </Button>
    </div>
  );
}
