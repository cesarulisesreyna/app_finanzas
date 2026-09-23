import { lazy, Suspense, useRef } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider, FAKE_AUTH, SignInPanel, SignUpPanel, useAppAuth } from '@/lib/auth';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ApiError, setTokenGetter } from '@/lib/api-client';
import { useProfile } from '@/lib/queries';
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
 * datos del usuario anterior.
 */
function AuthGate() {
  const { isLoaded, isSignedIn, userId, getToken } = useAppAuth();
  const qc = useQueryClient();
  const lastUser = useRef<string | null | undefined>(undefined);

  if (isLoaded && lastUser.current !== userId) {
    if (lastUser.current !== undefined) qc.clear();
    lastUser.current = userId ?? null;
  }

  // Se registra durante el render (asignación idempotente) porque los efectos
  // de los hijos —que disparan las consultas— corren antes que los del padre.
  setTokenGetter(isLoaded && isSignedIn ? getToken : null);

  if (!isLoaded) return <Splash />;
  if (!isSignedIn) {
    return (
      <Routes>
        <Route path="/entrar/*" element={<SignInScreen />} />
        <Route path="/registro/*" element={<SignInScreen signUp />} />
        <Route path="*" element={<Navigate to="/entrar" replace />} />
      </Routes>
    );
  }
  return <SignedInApp />;
}

function SignedInApp() {
  const profile = useProfile();
  useApplyTheme(profile.data?.theme);

  if (profile.isLoading) return <Splash />;
  if (profile.isError) {
    return (
      <div className="mx-auto max-w-md p-6">
        <ErrorState message={profile.error instanceof ApiError ? profile.error.message : 'No se pudo cargar tu perfil'} onRetry={() => profile.refetch()} />
      </div>
    );
  }
  if (!profile.data) return <OnboardingPage />;

  return (
    <QuickEntryProvider>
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
