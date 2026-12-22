import { ClerkProvider, useAuth } from '@clerk/expo';
import { useHostedAuth } from '@clerk/expo/hosted-auth';
import { tokenCache } from '@clerk/expo/token-cache';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

import { setTokenGetter } from './api';

const CLERK_KEY = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;

export const DEMO = __DEV__ && process.env.EXPO_PUBLIC_DEMO === '1';
export const AUTH_CONFIGURED = DEMO || !!CLERK_KEY;

interface Session {
  isLoaded: boolean;
  isSignedIn: boolean;
  userId: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession fuera de AuthProvider');
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  if (DEMO || !CLERK_KEY) return <DemoSession>{children}</DemoSession>;
  return (
    <ClerkProvider publishableKey={CLERK_KEY} tokenCache={tokenCache}>
      <ClerkSession>{children}</ClerkSession>
    </ClerkProvider>
  );
}

function ClerkSession({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, userId, getToken, signOut } = useAuth();
  const { startHostedAuth } = useHostedAuth();
  setTokenGetter(isSignedIn ? () => getToken() : null);

  const value: Session = {
    isLoaded,
    isSignedIn: !!isSignedIn,
    userId: userId ?? null,
    signIn: async () => {
      await startHostedAuth({ mode: 'sign-in' });
    },
    signOut: async () => {
      await signOut();
    },
  };
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

function DemoSession({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<string | null>(null);
  setTokenGetter(user ? async () => `test-user-${user}` : null);
  const value = useMemo<Session>(
    () => ({
      isLoaded: true,
      isSignedIn: !!user,
      userId: user,
      signIn: async () => setUser('emulador'),
      signOut: async () => setUser(null),
    }),
    [user],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
