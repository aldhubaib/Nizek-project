import { useEffect, useState } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as ScreenOrientation from "expo-screen-orientation";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { colors } from "@/theme";
import { initSentry, Sentry } from "@/lib/sentry";
import { useAutoUpdate } from "@/lib/auto-update";

export { ErrorBoundary } from "expo-router";

export const unstable_settings = {
  anchor: "(app)",
};

initSentry();

/**
 * Root: one QueryClient for the whole app and a dark-only Stack. Session
 * gating happens in (app)/_layout.tsx so the sign-in screen stays outside it.
 */
function RootLayout() {
  useAutoUpdate();
  useEffect(() => {
    void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
  }, []);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: false },
        },
      }),
  );

  return (
    <SafeAreaProvider>
      <KeyboardProvider preload={false}>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.screen },
          }}
        >
          <Stack.Screen name="(app)" />
          <Stack.Screen name="sign-in" options={{ animation: "fade" }} />
        </Stack>
      </QueryClientProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}

export default Sentry.wrap(RootLayout);
