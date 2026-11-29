import { useEffect } from "react";
import { Redirect, Stack } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { authClient, notifyUnauthorized, onClearSessionCache } from "@/lib/auth-client";
import { resolveCentrifugoWs } from "@/lib/config";
import { ApiError } from "@/lib/api";
import { clearAllOutboxes } from "@/features/thread/outbox-store";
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

  useEffect(() => {
    onClearSessionCache(() => {
      clearAllOutboxes();
      queryClient.clear();
    });
    return () => onClearSessionCache(null);
  }, [queryClient]);

  // A session the server no longer accepts (blocked, deleted, signed out
  // elsewhere): drop the local copy so the sign-in screen shows.
  const status = me.error instanceof ApiError ? me.error.status : 0;
  const sessionMessage = me.error instanceof Error ? me.error.message : "";
  useEffect(() => {
    if (status === 401 || sessionMessage === "ACCOUNT_BLOCKED") {
      void notifyUnauthorized(status, sessionMessage);
    }
  }, [status, sessionMessage]);

  // Session became null while still on an app route (revoked elsewhere).
  useEffect(() => {
    if (isPending) return;
    if (!session?.user) {
      clearAllOutboxes();
      queryClient.clear();
    }
  }, [isPending, session?.user, queryClient]);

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
                  gestureEnabled: true,
                }}
              />
              <Stack.Screen name="search" options={{ animation: "slide_from_right" }} />
              <Stack.Screen
                name="chat-info/[threadId]"
                options={{ animation: "slide_from_right", gestureEnabled: true }}
              />
              <Stack.Screen name="share" options={{ animation: "slide_from_bottom" }} />
              <Stack.Screen name="forward" options={{ animation: "slide_from_bottom" }} />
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
