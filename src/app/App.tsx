import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { persistQueryClientRestore, persistQueryClientSubscribe } from '@tanstack/query-persist-client-core';
import { WifiOff } from 'lucide-react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider, FAKE_AUTH, SignInPanel, SignUpPanel, useAppAuth } from '@/lib/auth';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ApiError, setTokenGetter } from '@/lib/api-client';
import { setForcedOffline, useBrowserOnline, useOnline } from '@/lib/online';
import {
  CACHE_BUSTER,
  CACHE_MAX_AGE_MS,
  clearOfflineSession,
  clearUserData,
  createUserPersister,
  getOfflineSession,
  isOfflineEnabled,
  requestPersistentStorage,
  resumePersistence,
  saveOfflineSession,
} from '@/lib/offline-store';
import { loadOutbox, syncOutbox, useOutbox } from '@/lib/outbox';
import { useFeedback } from '@/components/feedback';
import { CLERK_TIMEOUT_MS, decideBoot } from './boot';
import { useAccounts, useCategories, useDebts, useGoals, useProfile, useRules } from '@/lib/queries';
import { FeedbackProvider } from '@/components/feedback';
import { ErrorState, Loading } from '@/components/ui/misc';
import { QuickEntryProvider } from '@/features/transactions/QuickEntry';
import { Layout } from './Layout';
import { UpdatePrompt } from './UpdatePrompt';
import { useApplyTheme } from './theme';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { TransactionsPage } from '@/features/transactions/TransactionsPage';
import { PaymentsPage } from '@/features/recurring/PaymentsPage';
import { DebtDetailPage } from '@/features/debts/DebtDetailPage';
import { SavingsPage } from '@/features/savings/SavingsPage';
import { AccountsPage } from '@/features/accounts/AccountsPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { OnboardingPage } from '@/features/onboarding/OnboardingPage';

// Reportes (con Recharts) se cargan de forma diferida.
const ReportsPage = lazy(() => import('@/features/reports/ReportsPage'));

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      // Los datos se conservan en memoria el mismo tiempo que en el dispositivo.
      gcTime: 1000 * 60 * 60 * 24 * 14,
      refetchOnWindowFocus: true,
      retry: (count, err) => {
        if (err instanceof ApiError && [0, 400, 401, 403, 404, 422].includes(err.status)) return false;
        return count < 2;
      },
    },
  },
});

export function App() {
  return (
    <>
      <UpdatePrompt />
      <AppContent />
    </>
  );
}

function AppContent() {
  if (!PUBLISHABLE_KEY && !FAKE_AUTH) return <MissingConfig />;
  return (
    <BrowserRouter>
      <AuthProvider publishableKey={PUBLISHABLE_KEY ?? ''}>
        <QueryClientProvider client={queryClient}>
          <FeedbackProvider>
            <AuthGate />
          </FeedbackProvider>
        </QueryClientProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

/**
 * Rutas privadas: sin sesión solo se muestra el acceso. Al cambiar de
 * usuario o cerrar sesión se limpia toda la caché en memoria para no mostrar
 * datos del usuario anterior. Si el servicio de sesión no carga (sin
 * internet) y este dispositivo tuvo una sesión, se entra en modo sin conexión
 * con los datos guardados.
 */
function AuthGate() {
  const { isLoaded, isSignedIn, userId, getToken } = useAppAuth();
  const qc = useQueryClient();
  const browserOnline = useBrowserOnline();
  const [clerkTimedOut, setClerkTimedOut] = useState(false);
  const lastUser = useRef<string | null | undefined>(undefined);
  const offlineSession = getOfflineSession();

  useEffect(() => {
    if (isLoaded) return;
    const t = setTimeout(() => setClerkTimedOut(true), CLERK_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [isLoaded]);

  const mode = decideBoot({
    isLoaded,
    isSignedIn: !!isSignedIn,
    browserOnline,
    clerkTimedOut,
    offlineEnabled: isOfflineEnabled(),
    hasOfflineSession: offlineSession !== null,
  });
  const activeUser = mode === 'signedIn' ? (userId ?? null) : mode === 'offline' ? offlineSession!.userId : null;

  if (mode !== 'loading' && lastUser.current !== activeUser) {
    if (lastUser.current !== undefined) qc.clear();
    lastUser.current = activeUser;
  }

  // Se registra durante el render (asignación idempotente) porque los efectos
  // de los hijos —que disparan las consultas— corren antes que los del padre.
  setTokenGetter(mode === 'signedIn' ? getToken : null);
  setForcedOffline(mode === 'offline' && browserOnline);

  // La sesión terminó (cerrada en otro dispositivo o expirada): se borran los
  // datos guardados en este dispositivo. La cola de pendientes se conserva
  // para enviarla cuando el mismo usuario vuelva a entrar.
  useEffect(() => {
    if (mode !== 'signedOut') return;
    const s = getOfflineSession();
    if (!s) return;
    clearOfflineSession();
    void clearUserData(s.userId, { includeOutbox: false });
  }, [mode]);

  if (mode === 'loading') return <Splash />;
  if (mode === 'unreachable') return <Unreachable />;
  if (mode === 'signedOut') {
    return (
      <Routes>
        <Route path="/entrar/*" element={<SignInScreen />} />
        <Route path="/registro/*" element={<SignInScreen signUp />} />
        <Route path="*" element={<Navigate to="/entrar" replace />} />
      </Routes>
    );
  }
  return (
    <PersistGate key={activeUser!} userId={activeUser!}>
      <SignedInApp userId={activeUser!} canSync={mode === 'signedIn'} />
    </PersistGate>
  );
}

function withTimeout<T>(p: Promise<T>, ms = 2_000): Promise<T | void> {
  return Promise.race([p, new Promise<void>((r) => setTimeout(r, ms))]);
}

/**
 * Restaura del dispositivo los datos guardados del usuario antes de mostrar
 * la app y, a partir de ahí, guarda cada cambio (si el modo sin conexión está
 * activo en este dispositivo).
 */
function PersistGate({ userId, children }: { userId: string; children: ReactNode }) {
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe = () => {};
    resumePersistence();
    const persister = createUserPersister(userId);
    void (async () => {
      if (isOfflineEnabled()) {
        try {
          await withTimeout(persistQueryClientRestore({ queryClient: qc, persister, buster: CACHE_BUSTER, maxAge: CACHE_MAX_AGE_MS }));
          // Lo restaurado se muestra de inmediato, pero se vuelve a pedir en cuanto haya conexión.
          await qc.invalidateQueries({ refetchType: 'none' });
        } catch {
          /* caché ilegible: se ignora */
        }
      }
      try {
        await withTimeout(loadOutbox(userId));
      } catch {
        /* sin almacenamiento disponible */
      }
      if (cancelled) return;
      if (isOfflineEnabled()) {
        unsubscribe = persistQueryClientSubscribe({
          queryClient: qc,
          persister,
          buster: CACHE_BUSTER,
          dehydrateOptions: { shouldDehydrateQuery: (q) => q.state.status === 'success' },
        });
        void requestPersistentStorage();
      }
      setReady(true);
    })();
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [userId, qc]);

  if (!ready) return <Splash />;
  return <>{children}</>;
}

/**
 * Con conexión, carga los datos básicos para que queden guardados en el
 * dispositivo aunque el usuario no haya abierto esas pantallas (la captura
 * rápida sin conexión necesita cuentas y categorías).
 */
function OfflinePrefetch() {
  useAccounts();
  useAccounts(true);
  useCategories();
  useGoals();
  useDebts();
  useRules();
  return null;
}

/** Envía la cola de pendientes cuando hay conexión y sesión válida. */
function OutboxSync() {
  const online = useOnline();
  const pending = useOutbox().filter((p) => p.status === 'pending').length;
  const qc = useQueryClient();
  const { toast } = useFeedback();

  useEffect(() => {
    if (!online || pending === 0) return;
    const run = async () => {
      const { synced, failed } = await syncOutbox();
      // Se actualiza aunque el efecto ya se haya reiniciado (la cola cambió al enviar).
      if (synced > 0) {
        await qc.invalidateQueries();
        toast(synced === 1 ? '1 movimiento sincronizado' : `${synced} movimientos sincronizados`);
      }
      if (failed > 0) toast(`${failed} movimiento(s) no se pudieron guardar. Revísalos en Movimientos.`, { tone: 'error' });
    };
    void run();
    // Reintento periódico mientras queden pendientes (p. ej. conexión inestable).
    const t = setInterval(() => void run(), 30_000);
    return () => clearInterval(t);
  }, [online, pending, qc, toast]);

  return null;
}

function SignedInApp({ userId, canSync }: { userId: string; canSync: boolean }) {
  const profile = useProfile();
  useApplyTheme(profile.data?.theme);

  // Recuerda en este dispositivo quién tenía la sesión (para abrir sin conexión).
  useEffect(() => {
    if (canSync && profile.data && isOfflineEnabled()) saveOfflineSession(userId, profile.data.displayName);
  }, [canSync, profile.data, userId]);

  if (profile.isPending) return profile.fetchStatus === 'paused' || profile.isError ? <OfflineNoData /> : <Splash />;
  if (profile.isError && !profile.data) {
    return (
      <div className="mx-auto max-w-md p-6">
        <ErrorState message={profile.error instanceof ApiError ? profile.error.message : 'No se pudo cargar tu perfil'} onRetry={() => profile.refetch()} />
      </div>
    );
  }
  if (!profile.data) return <OnboardingPage />;

  return (
    <QuickEntryProvider>
      {canSync && <OutboxSync />}
      {canSync && isOfflineEnabled() && <OfflinePrefetch />}
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<DashboardPage />} />
          <Route path="movimientos" element={<TransactionsPage />} />
          <Route path="pagos" element={<PaymentsPage />} />
          <Route path="pagos/deudas/:id" element={<DebtDetailPage />} />
          <Route
            path="resumen"
            element={
              <Suspense fallback={<Loading label="Cargando reportes…" />}>
                <ReportsPage />
              </Suspense>
            }
          />
          <Route path="ahorro" element={<SavingsPage />} />
          <Route path="cuentas" element={<AccountsPage />} />
          <Route path="ajustes" element={<SettingsPage />} />
          <Route path="entrar/*" element={<Navigate to="/" replace />} />
          <Route path="registro/*" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </QuickEntryProvider>
  );
}

function SignInScreen({ signUp = false }: { signUp?: boolean }) {
  useApplyTheme(undefined);
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 px-4 py-10">
      <div className="flex items-center gap-3 text-2xl font-bold">
        <img src="/icons/favicon.svg" alt="" className="h-10 w-10" /> Mis Finanzas
      </div>
      {signUp ? <SignUpPanel /> : <SignInPanel />}
    </div>
  );
}

function Unreachable() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <WifiOff className="h-8 w-8 text-muted-foreground" aria-hidden />
      <p className="text-lg font-semibold">Sin conexión</p>
      <p className="text-sm text-muted-foreground">
        Para entrar necesitas internet. Después de iniciar sesión una vez, podrás abrir la app sin conexión en este dispositivo.
      </p>
      <button type="button" className="mt-2 font-semibold text-primary" onClick={() => window.location.reload()}>
        Reintentar
      </button>
    </div>
  );
}

function OfflineNoData() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <WifiOff className="h-8 w-8 text-muted-foreground" aria-hidden />
      <p className="text-lg font-semibold">Sin conexión</p>
      <p className="text-sm text-muted-foreground">
        Aún no hay datos guardados en este dispositivo. Conéctate a internet una vez para poder usar la app sin conexión.
      </p>
    </div>
  );
}

function Splash() {
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <Loading />
    </div>
  );
}

function MissingConfig() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-3 p-6" data-testid="missing-config">
      <h1 className="text-2xl font-bold">Mis Finanzas</h1>
      <p>
        Falta configurar <code>VITE_CLERK_PUBLISHABLE_KEY</code>. Copia <code>.env.example</code> a <code>.env.local</code>, agrega
        tus claves de Clerk y MongoDB, y reinicia el servidor. Consulta el README.
      </p>
    </div>
  );
}
