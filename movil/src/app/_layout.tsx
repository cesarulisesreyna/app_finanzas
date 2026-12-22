import '@/global.css';

import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useUniwind } from 'uniwind';

import { ApiError, errorMessage } from '@/lib/api';
import { AuthProvider, useSession } from '@/lib/auth';
import { useProfile } from '@/lib/queries';
import { ErrorView, Loading } from '@/ui';
import { useColors } from '@/ui/theme';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: (count, err) => !(err instanceof ApiError && err.status > 0 && err.status < 500) && count < 2,
    },
  },
});

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AuthProvider>
          <QueryClientProvider client={queryClient}>
            <Navigator />
          </QueryClientProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Navigator() {
  const session = useSession();
  const qc = useQueryClient();
  const { theme } = useUniwind();
  const colors = useColors();
  const profile = useProfile(session.isSignedIn);

  useEffect(() => {
    if (session.isLoaded && !session.isSignedIn) qc.clear();
  }, [session.isLoaded, session.isSignedIn, qc]);

  if (!session.isLoaded) return <Loading />;
  if (session.isSignedIn && profile.data === undefined) {
    if (profile.isError) return <ErrorView message={errorMessage(profile.error)} onRetry={() => void profile.refetch()} />;
    return <Loading />;
  }

  const ready = session.isSignedIn && !!profile.data;
  return (
    <>
      <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={!session.isSignedIn}>
          <Stack.Screen name="entrar" />
        </Stack.Protected>
        <Stack.Protected guard={session.isSignedIn && !profile.data}>
          <Stack.Screen name="configurar" />
        </Stack.Protected>
        <Stack.Protected guard={ready}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="registrar" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="nuevo-pago" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="nueva-meta" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="ajustes" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen
            name="desglose"
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: 'fitToContents',
              sheetCornerRadius: 28,
              contentStyle: { backgroundColor: colors.card },
            }}
          />
        </Stack.Protected>
      </Stack>
    </>
  );
}
