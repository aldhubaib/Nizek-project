import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { GlassView } from "expo-glass-effect";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { usePathname, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, space, type } from "@/theme";
import { liquidGlass } from "@/components/liquid-glass";
import { HEADER_ROW } from "@/features/thread/ChatHeader";
import { useActiveVoiceTrack, useVoiceActions, useVoiceBarVisible } from "./playback";
import { VOICE_RATES, useVoiceRate } from "./voice-memory";
import { formatVoiceClock } from "./waveform";

const BAR_HEIGHT = 46;
/** Vertical room screens add at the top when the floating voice bar is visible. */
export const VOICE_BAR_OFFSET = BAR_HEIGHT + 8;

/** Extra top inset (0 or VOICE_BAR_OFFSET) for a screen. Never re-renders on playback ticks. */
export function useVoiceBarInset(currentThreadId?: string | null): number {
  return useVoiceBarVisible(currentThreadId) ? VOICE_BAR_OFFSET : 0;
}

function threadIdFromPath(pathname: string): string | null {
  if (!pathname.startsWith("/chat/")) return null;
  const raw = pathname.slice("/chat/".length).split("/")[0];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Floating top mini-player shown when a voice note keeps playing after leaving
 * its chat. Tapping the title jumps back to that chat; close stops playback.
 */
export function VoiceMiniPlayer() {
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const active = useActiveVoiceTrack();
  const actions = useVoiceActions();
  const rate = useVoiceRate();

  const currentThreadId = threadIdFromPath(pathname);
  if (!active || active.ended || !actions) return null;
  if (currentThreadId && active.meta?.threadId === currentThreadId) return null;

  const isChatScreen = currentThreadId !== null;
  const top = isChatScreen ? insets.top + HEADER_ROW + 4 : insets.top + 4;
  const progress = active.duration > 0 ? Math.min(1, Math.max(0, active.position / active.duration)) : 0;

  const title = active.meta?.senderName || "Voice message";
  const groupSuffix =
    active.meta?.isGroup && active.meta.threadTitle ? ` · ${active.meta.threadTitle}` : "";
  const timeLabel =
    active.duration > 0
      ? `${formatVoiceClock(active.position * 1000)} / ${formatVoiceClock(active.duration * 1000)}`
      : formatVoiceClock(active.position * 1000);

  const onToggle = () => {
    actions.toggle(active.url, active.duration > 0 ? active.duration * 1000 : null);
  };

  const onCycleRate = () => {
    const at = VOICE_RATES.indexOf(rate as (typeof VOICE_RATES)[number]);
    actions.setRate(VOICE_RATES[(at + 1) % VOICE_RATES.length]);
    void Haptics.selectionAsync().catch(() => {});
  };

  const onOpenOrigin = () => {
    const meta = active.meta;
    if (!meta?.threadId) return;
    router.push({
      pathname: "/chat/[threadId]",
      params: meta.messageId ? { threadId: meta.threadId, messageId: meta.messageId } : { threadId: meta.threadId },
    });
  };

  return (
    <View style={[styles.wrap, { top }]} pointerEvents="box-none">
      <BarSurface style={styles.pill}>
        <Pressable
          onPress={onToggle}
          hitSlop={8}
          style={({ pressed }) => [styles.play, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={active.playing ? "Pause voice message" : "Play voice message"}
        >
          {active.loading ? (
            <ActivityIndicator size="small" color={colors.white} />
          ) : (
            <Ionicons
              name={active.playing ? "pause" : "play"}
              size={16}
              color={colors.white}
              style={!active.playing ? styles.playNudge : undefined}
            />
          )}
        </Pressable>

        <Pressable
          onPress={onOpenOrigin}
          disabled={!active.meta?.threadId}
          style={({ pressed }) => [styles.center, pressed && active.meta?.threadId && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Open voice message from ${title}`}
        >
          <Text style={styles.title} numberOfLines={1}>
            {title}
            {groupSuffix ? <Text style={styles.group}>{groupSuffix}</Text> : null}
          </Text>
          <Text style={styles.time} numberOfLines={1}>
            {timeLabel}
          </Text>
        </Pressable>

        <Pressable
          onPress={onCycleRate}
          hitSlop={8}
          style={({ pressed }) => [styles.rate, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Playback speed ${rate}×`}
        >
          <Text style={styles.rateText} numberOfLines={1} allowFontScaling={false}>
            {`${rate}×`}
          </Text>
        </Pressable>

        <Pressable
          onPress={actions.stop}
          hitSlop={8}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Close voice player"
        >
          <Ionicons name="close" size={19} color={colors.textSecondary} />
        </Pressable>

        <View pointerEvents="none" style={styles.track}>
          <View style={[styles.trackFill, { width: `${progress * 100}%` }]} />
        </View>
      </BarSurface>
    </View>
  );
}

function BarSurface({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  if (liquidGlass()) {
    return (
      <GlassView glassEffectStyle="regular" colorScheme="dark" isInteractive style={style}>
        {children}
      </GlassView>
    );
  }
  return <View style={[style, styles.solid]}>{children}</View>;
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: space.sm,
    right: space.sm,
    zIndex: 30,
  },
  pill: {
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    paddingLeft: 7,
    paddingRight: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    overflow: "hidden",
  },
  solid: {
    backgroundColor: "rgba(28, 28, 30, 0.94)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.1)",
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  play: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  playNudge: { marginLeft: 2 },
  center: { flex: 1, justifyContent: "center", gap: 1 },
  title: { fontSize: 14, fontWeight: "600", color: colors.textPrimary },
  group: { fontWeight: "400", color: colors.textSecondary },
  time: {
    ...type.caption,
    fontSize: 11,
    color: colors.textSecondary,
    fontVariant: ["tabular-nums"],
  },
  rate: {
    width: 42,
    height: 24,
    paddingHorizontal: 4,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.14)",
  },
  rateText: {
    ...type.caption,
    fontSize: 12,
    lineHeight: 14,
    fontWeight: "700",
    color: colors.textPrimary,
    fontVariant: ["tabular-nums"],
  },
  close: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.7 },
  track: {
    position: "absolute",
    left: 20,
    right: 20,
    bottom: 0,
    height: 2,
    backgroundColor: "rgba(255, 255, 255, 0.1)",
  },
  trackFill: {
    height: 2,
    backgroundColor: colors.primaryStrong,
    borderRadius: 1,
  },
});
