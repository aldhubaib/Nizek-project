import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Image } from "expo-image";
import { VideoView, useVideoPlayer } from "expo-video";
import { GlassView } from "expo-glass-effect";
import * as Haptics from "expo-haptics";
import * as ScreenOrientation from "expo-screen-orientation";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { format, isSameYear, isToday, isYesterday } from "date-fns";
import type { Attachment, Message } from "@/lib/types";
import { colors, memberColor, radius, space, type } from "@/theme";
import { Avatar } from "@/components/Avatar";
import { liquidGlass } from "@/components/liquid-glass";
import { copyImageAttachment, saveAttachmentToPhotos, shareAttachment } from "@/features/share/export";
import { isVideoAttachment } from "./cards";

/** What a tap on a picture or video opens: the message's media, starting at one of them. */
export type MediaOpen = { media: Attachment[]; index: number; message: Message };

type Busy = "share" | "save" | "copy" | null;

export function MediaViewer({
  open,
  context,
  memberId,
  onClose,
}: {
  open: MediaOpen | null;
  /** Chat name for the "in: …" line. */
  context: string | null;
  memberId: string;
  onClose: () => void;
}) {
  const isOpen = Boolean(open);
  useEffect(() => {
    if (!isOpen) return;
    void ScreenOrientation.unlockAsync().catch(() => {});
    return () => {
      void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, [isOpen]);

  return (
    <Modal
      visible={isOpen}
      transparent
      animationType="fade"
      statusBarTranslucent
      supportedOrientations={["portrait", "landscape", "landscape-left", "landscape-right"]}
      onRequestClose={onClose}
    >
      <View style={styles.screen}>
        {open ? (
          <ViewerBody key={`${open.message.id}:${open.index}`} open={open} context={context} memberId={memberId} onClose={onClose} />
        ) : null}
      </View>
    </Modal>
  );
}

function ViewerBody({
  open,
  context,
  memberId,
  onClose,
}: {
  open: MediaOpen;
  context: string | null;
  memberId: string;
  onClose: () => void;
}) {
  const { media, message } = open;
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const listRef = useRef<FlatList<Attachment>>(null);
  const [index, setIndex] = useState(open.index);
  const [chrome, setChrome] = useState(true);
  const current = media[index] ?? media[0];
  const actions = useViewerActions(current);
  const many = media.length > 1;

  // Keep the active page centered when rotating between portrait and landscape.
  useEffect(() => {
    if (many && index > 0) {
      listRef.current?.scrollToOffset({ offset: width * index, animated: false });
    }
  }, [width, many, index]);

  const goTo = (next: number) => {
    const clamped = Math.max(0, Math.min(media.length - 1, next));
    listRef.current?.scrollToIndex({ index: clamped, animated: true });
    setIndex(clamped);
  };

  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(e.nativeEvent.contentOffset.x / width);
    if (next !== index) setIndex(next);
  };

  const author = message.authorId === memberId ? "You" : message.authorName;

  return (
    <>
      <FlatList
        ref={listRef}
        data={media}
        keyExtractor={(a) => a.id}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        initialScrollIndex={open.index}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onMomentumScrollEnd={onScrollEnd}
        renderItem={({ item, index: i }) => (
          <View style={{ width, height }}>
            {isVideoAttachment(item) ? (
              <VideoPage video={item} active={i === index} top={insets.top + 64} bottom={insets.bottom + 72} />
            ) : (
              <ImagePage image={item} width={width} height={height} onTap={() => setChrome((v) => !v)} />
            )}
          </View>
        )}
      />

      {chrome ? (
        <>
          <View style={[styles.topBar, { top: insets.top + space.sm }]} pointerEvents="box-none">
            <Glass style={styles.senderPill}>
              <Avatar name={message.authorName} uri={message.authorImageUrl} size={28} color={memberColor(message.authorId)} />
              <View style={styles.senderText}>
                <Text style={styles.senderLine} numberOfLines={1}>
                  <Text style={styles.senderName}>{author}</Text>
                  <Text style={styles.senderTime}>{`  ${viewerTime(message.createdAt)}`}</Text>
                </Text>
                {context ? (
                  <Text style={styles.senderContext} numberOfLines={1}>
                    {`in: ${context}`}
                  </Text>
                ) : null}
              </View>
            </Glass>
            <GlassButton icon="close" label="Close" onPress={onClose} />
          </View>

          {many && index > 0 ? (
            <View style={[styles.arrow, styles.arrowLeft]} pointerEvents="box-none">
              <GlassButton icon="chevron-back" label="Previous" small onPress={() => goTo(index - 1)} />
            </View>
          ) : null}
          {many && index < media.length - 1 ? (
            <View style={[styles.arrow, styles.arrowRight]} pointerEvents="box-none">
              <GlassButton icon="chevron-forward" label="Next" small onPress={() => goTo(index + 1)} />
            </View>
          ) : null}

          {actions.notice ? (
            <View pointerEvents="none" style={[styles.noticeWrap, { bottom: insets.bottom + 80 }]}>
              <Glass style={styles.notice}>
                <Text style={styles.noticeText}>{actions.notice}</Text>
              </Glass>
            </View>
          ) : null}

          <View style={[styles.bottomBar, { bottom: Math.max(insets.bottom, space.md) + space.xs }]} pointerEvents="box-none">
            <Glass style={styles.actionPill}>
              <PillAction icon="share-outline" label="Share" busy={actions.busy} kind="share" onPress={actions.onShare} />
              <PillAction icon="download-outline" label="Save to Photos" busy={actions.busy} kind="save" onPress={actions.onSave} />
              {current.isImage ? (
                <PillAction icon="copy-outline" label="Copy image" busy={actions.busy} kind="copy" onPress={actions.onCopy} />
              ) : null}
            </Glass>
            {many ? (
              <Glass style={styles.counter}>
                <Text style={styles.counterText}>{`${index + 1} of ${media.length}`}</Text>
              </Glass>
            ) : null}
          </View>
        </>
      ) : null}
    </>
  );
}

function ImagePage({ image, width, height, onTap }: { image: Attachment; width: number; height: number; onTap: () => void }) {
  const [failed, setFailed] = useState(false);
  return (
    <ScrollView
      style={{ width, height }}
      contentContainerStyle={styles.page}
      maximumZoomScale={4}
      minimumZoomScale={1}
      centerContent
      bouncesZoom
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
    >
      <Pressable onPress={onTap} accessibilityRole="image" accessibilityLabel={image.name}>
        <Image source={{ uri: image.url }} style={{ width, height }} contentFit="contain" onError={() => setFailed(true)} />
      </Pressable>
      {failed ? <Text style={styles.error}>{"Couldn't load this picture."}</Text> : null}
    </ScrollView>
  );
}

/** The player only plays while its page is on screen. */
function VideoPage({ video, active, top, bottom }: { video: Attachment; active: boolean; top: number; bottom: number }) {
  const player = useVideoPlayer(video.url);
  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [active, player]);
  return (
    <VideoView
      player={player}
      style={[styles.video, { marginTop: top, marginBottom: bottom }]}
      contentFit="contain"
      nativeControls
      fullscreenOptions={{ enable: false }}
      allowsPictureInPicture={false}
    />
  );
}

function useViewerActions(attachment: Attachment) {
  const [busy, setBusy] = useState<Busy>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const flash = useCallback((text: string) => {
    setNotice(text);
    setTimeout(() => setNotice((cur) => (cur === text ? null : cur)), 1800);
  }, []);

  const run = useCallback(
    async (kind: Exclude<Busy, null>, fn: () => Promise<void>, done: string | null, failTitle: string) => {
      if (busy) return;
      setBusy(kind);
      try {
        await fn();
        if (done) {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          flash(done);
        }
      } catch (e) {
        Alert.alert(failTitle, e instanceof Error ? e.message : "Please try again.");
      } finally {
        setBusy(null);
      }
    },
    [busy, flash],
  );

  return {
    busy,
    notice,
    onShare: () => void run("share", () => shareAttachment(attachment), null, "Couldn't share"),
    onSave: () => void run("save", () => saveAttachmentToPhotos(attachment), "Saved to Photos", "Couldn't save"),
    onCopy: () => void run("copy", () => copyImageAttachment(attachment), "Image copied", "Couldn't copy"),
  };
}

function PillAction({
  icon,
  label,
  kind,
  busy,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  kind: Exclude<Busy, null>;
  busy: Busy;
  onPress: () => void;
}) {
  const loading = busy === kind;
  return (
    <Pressable
      onPress={onPress}
      disabled={busy !== null}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.pillAction, pressed && { opacity: 0.6 }, busy !== null && !loading && { opacity: 0.45 }]}
    >
      {loading ? <ActivityIndicator size="small" color={colors.white} /> : <Ionicons name={icon} size={22} color={colors.white} />}
    </Pressable>
  );
}

function GlassButton({
  icon,
  label,
  small,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  small?: boolean;
  onPress: () => void;
}) {
  const size = small ? 40 : 44;
  return (
    <Pressable onPress={onPress} hitSlop={small ? 8 : 4} accessibilityRole="button" accessibilityLabel={label}>
      <Glass style={[styles.round, { width: size, height: size, borderRadius: size / 2 }]}>
        <Ionicons name={icon} size={small ? 20 : 22} color={colors.white} />
      </Glass>
    </Pressable>
  );
}

function Glass({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  if (liquidGlass()) {
    return (
      <GlassView glassEffectStyle="regular" colorScheme="dark" style={style}>
        {children}
      </GlassView>
    );
  }
  return <View style={[style, styles.solid]}>{children}</View>;
}

/** "Nov 10 at 7:02 AM", "Today at 7:02 AM", Slack's viewer header. */
function viewerTime(iso: string): string {
  const d = new Date(iso);
  const time = format(d, "h:mm a");
  if (isToday(d)) return `Today at ${time}`;
  if (isYesterday(d)) return `Yesterday at ${time}`;
  return `${format(d, isSameYear(d, new Date()) ? "MMM d" : "MMM d, yyyy")} at ${time}`;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000" },
  page: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
  video: { flex: 1, width: "100%" },
  error: { ...type.subhead, color: colors.textSecondary, position: "absolute" },
  solid: { backgroundColor: "rgba(40,40,44,0.82)" },
  topBar: {
    position: "absolute",
    left: space.md,
    right: space.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.sm,
  },
  senderPill: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingLeft: 6,
    paddingRight: 14,
    paddingVertical: 6,
    borderRadius: radius.pill,
    overflow: "hidden",
  },
  senderText: { flexShrink: 1 },
  senderLine: { ...type.footnote, color: colors.white },
  senderName: { fontWeight: "700" },
  senderTime: { color: "rgba(255,255,255,0.75)" },
  senderContext: { ...type.caption, color: "rgba(255,255,255,0.7)" },
  round: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
  arrow: { position: "absolute", top: "50%", marginTop: -20 },
  arrowLeft: { left: space.sm },
  arrowRight: { right: space.sm },
  bottomBar: {
    position: "absolute",
    left: space.md,
    right: space.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  actionPill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    height: 48,
    borderRadius: radius.pill,
    overflow: "hidden",
  },
  pillAction: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  counter: { paddingHorizontal: 14, height: 36, borderRadius: radius.pill, justifyContent: "center", overflow: "hidden" },
  counterText: { ...type.footnote, color: colors.white, fontVariant: ["tabular-nums"] },
  noticeWrap: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  notice: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: radius.pill, overflow: "hidden" },
  noticeText: { ...type.footnote, color: colors.white },
});
