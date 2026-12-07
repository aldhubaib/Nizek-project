import { useEffect, useState } from "react";
import { Redirect, Stack } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { authClient, notifyUnauthorized, onClearSessionCache } from "@/lib/auth-client";
import { resolveCentrifugoWs } from "@/lib/config";
import { ApiError } from "@/lib/api";
import { clearLocalStore, loadCachedMe, saveCachedMe } from "@/lib/local-store";
import type { Me } from "@/lib/types";
import { colors } from "@/theme";
import { MeProvider, useMeQuery } from "@/features/session/me";
import { RealtimeProvider } from "@/realtime/centrifugo";
import { InboxSync } from "@/features/inbox/useInbox";
import { PushProvider } from "@/features/push/PushProvider";
import { VoicePlaybackProvider } from "@/features/voice/playback";
import { VoiceMiniPlayer } from "@/features/voice/VoiceMiniPlayer";
import { EmptyState, LoadingState } from "@/components/EmptyState";
import { View } from "react-native";

/**
 * Everything behind sign-in. If we have a cached `Me` in SQLite, mount the
 * shell and inbox on frame 1 while validating the Better Auth session and
 * `/api/mobile/me` in the background. A 401 / revoked session wipes local
 * storage and redirects to `/sign-in`.
 */
export default function AppLayout() {
  const [cachedMe, setCachedMe] = useState<Me | null>(() => loadCachedMe());
  const { data: session, isPending } = authClient.useSession();
  const queryClient = useQueryClient();
  const me = useMeQuery(Boolean(session?.user) || Boolean(cachedMe));

  useEffect(() => {
    if (me.data) {
      saveCachedMe(me.data);
    }
  }, [me.data]);

  useEffect(() => {
    onClearSessionCache(() => {
      clearLocalStore();
      setCachedMe(null);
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
      clearLocalStore();
      queryClient.clear();
    }
  }, [isPending, session?.user, queryClient]);

  const activeMe = me.data ?? cachedMe;

  if (!activeMe) {
    if (isPending) return <Splash />;
    if (!session?.user) return <Redirect href="/sign-in" />;
    if (me.isPending) return <Splash />;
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

  if (!isPending && !session?.user) return <Redirect href="/sign-in" />;

  const wsUrl = resolveCentrifugoWs(activeMe.realtime.wsUrl);

  return (
    <MeProvider me={activeMe}>
      <RealtimeProvider wsUrl={wsUrl} memberId={activeMe.user.id}>
        <InboxSync />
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
                  gestureEnabled: false,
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
