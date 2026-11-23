import { useEffect } from "react";
import { Redirect, Stack } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { authClient, signOut } from "@/lib/auth-client";
import { resolveCentrifugoWs } from "@/lib/config";
import { ApiError } from "@/lib/api";
import { colors } from "@/theme";
import { MeProvider, useMeQuery } from "@/features/session/me";
import { RealtimeProvider } from "@/realtime/centrifugo";
import { PushProvider } from "@/features/push/PushProvider";
import { VoicePlaybackProvider } from "@/features/voice/playback";
import { VoiceMiniPlayer } from "@/features/voice/VoiceMiniPlayer";
import { EmptyState, LoadingState } from "@/components/EmptyState";
import { View } from "react-native";

/**
 * Everything behind sign-in. Waits for the Better Auth session, then for
 * `/api/mobile/me` (the panel's view of the user), then mounts realtime.
 */
export default function AppLayout() {
  const { data: session, isPending } = authClient.useSession();
  const queryClient = useQueryClient();
  const me = useMeQuery(Boolean(session?.user));

  // A session the server no longer accepts (blocked, deleted, signed out
  // elsewhere): drop the local copy so the sign-in screen shows.
  const status = me.error instanceof ApiError ? me.error.status : 0;
  useEffect(() => {
    if (status === 401 || status === 403) {
      void signOut().then(() => queryClient.clear());
    }
  }, [status, queryClient]);

  if (isPending) return <Splash />;
  if (!session?.user) return <Redirect href="/sign-in" />;

  if (me.isPending) return <Splash />;
  if (me.isError || !me.data) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.screen }}>
        <EmptyState
          icon="cloud-offline-outline"
          title="Can't reach Nizek"
          body={me.error instanceof Error ? me.error.message : "Please try again."}
          actionLabel="Retry"
          onAction={() => void me.refetch()}
        />
      </View>
    );
  }

  const wsUrl = resolveCentrifugoWs(me.data.realtime.wsUrl);

  return (
    <MeProvider me={me.data}>
      <RealtimeProvider wsUrl={wsUrl} memberId={me.data.user.id}>
        <PushProvider>
          <VoicePlaybackProvider>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.screen },
              }}
            >
              <Stack.Screen name="(tabs)" />
              <Stack.Screen
                name="chat/[threadId]"
                options={{
                  animation: "slide_from_right",
                  // Swipe right replies to a message. The edge swipe must not pop the chat.
                  gestureEnabled: false,
                  fullScreenGestureEnabled: false,
                }}
              />
              <Stack.Screen name="search" options={{ animation: "slide_from_right" }} />
              <Stack.Screen name="share" options={{ animation: "slide_from_bottom" }} />
            </Stack>
            <VoiceMiniPlayer />
          </VoicePlaybackProvider>
        </PushProvider>
      </RealtimeProvider>
    </MeProvider>
  );
}

function Splash() {
  return (
    <View style={{ flex: 1, backgroundColor: colors.screen }}>
      <LoadingState />
    </View>
  );
}
