import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { ClerkProvider, SignIn, SignUp, UserButton, useAuth, useClerk, useUser } from '@clerk/react';
import { esMX } from '@clerk/localizations';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';

/**
 * Capa de autenticación de la app. En producción SIEMPRE es Clerk.
 * El modo falso solo existe en `vite dev` con VITE_E2E_FAKE_AUTH=1 (pruebas
 * E2E locales); `import.meta.env.DEV` es false en el build, así que ese
 * código se elimina del bundle de producción.
 */
export const FAKE_AUTH = import.meta.env.DEV && import.meta.env.VITE_E2E_FAKE_AUTH === '1';

export interface AppAuth {
  isLoaded: boolean;
  isSignedIn: boolean;
  userId: string | null;
  email: string | null;
  firstName: string | null;
  getToken: () => Promise<string | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AppAuth | null>(null);

export function useAppAuth(): AppAuth {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAppAuth fuera de AuthProvider');
  return ctx;
}

export function AuthProvider({ publishableKey, children }: { publishableKey: string; children: ReactNode }) {
  if (FAKE_AUTH) return <FakeAuthProvider>{children}</FakeAuthProvider>;
  return <ClerkAuthProvider publishableKey={publishableKey}>{children}</ClerkAuthProvider>;
}

function ClerkAuthProvider({ publishableKey, children }: { publishableKey: string; children: ReactNode }) {
  const navigate = useNavigate();
  return (
    <ClerkProvider
      publishableKey={publishableKey}
      localization={esMX}
      routerPush={(to) => navigate(to)}
      routerReplace={(to) => navigate(to, { replace: true })}
      signInUrl="/entrar"
      signUpUrl="/registro"
      afterSignOutUrl="/entrar"
    >
      <ClerkBridge>{children}</ClerkBridge>
    </ClerkProvider>
  );
}

function ClerkBridge({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, userId, getToken } = useAuth();
  const { user } = useUser();
  const clerk = useClerk();
  const value = useMemo<AppAuth>(
    () => ({
      isLoaded,
      isSignedIn: !!isSignedIn,
      userId: userId ?? null,
      email: user?.primaryEmailAddress?.emailAddress ?? null,
      firstName: user?.firstName ?? null,
      getToken: () => getToken(),
      signOut: () => clerk.signOut({ redirectUrl: '/entrar' }),
    }),
    [isLoaded, isSignedIn, userId, user, getToken, clerk],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

const FAKE_KEY = 'mf:e2e-user';

function FakeAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<string | null>(() => sessionStorage.getItem(FAKE_KEY));
  const signOut = useCallback(async () => {
    sessionStorage.removeItem(FAKE_KEY);
    setUser(null);
  }, []);
  // Solo pruebas E2E: simula que el servicio de sesión no carga (sin internet).
  const sessionServiceDown = sessionStorage.getItem('mf:e2e-clerk-down') === '1';
  const value = useMemo<AppAuth>(
    () => ({
      isLoaded: !sessionServiceDown,
      isSignedIn: !!user,
      userId: user,
      email: user ? `${user}@ejemplo.test` : null,
      firstName: user ? 'Prueba' : null,
      getToken: async () => (user ? `test-user-${user}` : null),
      signOut,
    }),
    [user, signOut, sessionServiceDown],
  );
  return (
    <AuthContext.Provider value={value}>
      <FakeSignInContext.Provider value={setUser}>{children}</FakeSignInContext.Provider>
    </AuthContext.Provider>
  );
}

const FakeSignInContext = createContext<((u: string) => void) | null>(null);

export function SignInPanel() {
  const setFake = useContext(FakeSignInContext);
  if (FAKE_AUTH && setFake) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-warning bg-warning-soft p-6 text-center">
        <p className="text-sm font-semibold text-warning">Modo de pruebas local (sin Clerk)</p>
        <Button
          onClick={() => {
            const id = new URLSearchParams(location.search).get('user') ?? 'e2e';
            sessionStorage.setItem(FAKE_KEY, id);
            setFake(id);
          }}
        >
          Entrar como usuario de prueba
        </Button>
      </div>
    );
  }
  return <SignIn routing="path" path="/entrar" signUpUrl="/registro" fallbackRedirectUrl="/" />;
}

export function UserMenu() {
  if (FAKE_AUTH) return null;
  return <UserButton />;
}

/** Registro de cuenta (Clerk). En el modo de pruebas local se usa el mismo acceso simulado. */
export function SignUpPanel() {
  if (FAKE_AUTH) return <SignInPanel />;
  return <SignUp routing="path" path="/registro" signInUrl="/entrar" fallbackRedirectUrl="/" />;
}
