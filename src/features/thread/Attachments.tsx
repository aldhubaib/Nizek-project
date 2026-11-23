import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Image } from "expo-image";
import { VideoView, useVideoPlayer } from "expo-video";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Attachment } from "@/lib/types";
import { fileExtension, formatBytes } from "@/lib/format";
import { openUrl } from "@/lib/panel-links";
import { colors, radius, space, type } from "@/theme";
import { VoiceMessage, isVoiceAttachment } from "@/features/voice/VoiceMessage";
import {
  copyImageAttachment,
  previewAttachment,
  saveAttachmentToPhotos,
  shareAttachment,
} from "@/features/share/export";
import { isVideoAttachment } from "./cards";

const MAX_IMAGE = 240;

/**
 * Same split as the panel's `MessageRow`: pictures as one photo or a 2-column
 * grid, videos as one player tile or a 2-column grid, voice notes as a
 * playable pill, everything else as a document card.
 */
export type MediaHandlers = {
  onOpenImage: (a: Attachment) => void;
  onOpenVideo: (a: Attachment) => void;
};

export function AttachmentList({
  attachments,
  outgoing,
  onOpenImage,
  onOpenVideo,
  width = MAX_IMAGE,
}: MediaHandlers & {
  attachments: Attachment[];
  outgoing: boolean;
  /** Media column width; cards stretch it to their inner width. */
  width?: number;
}) {
  const images = attachments.filter((a) => a.isImage);
  const videos = attachments.filter((a) => !a.isImage && isVideoAttachment(a));
  const files = attachments.filter((a) => !a.isImage && !isVideoAttachment(a));
  const cell = (width - 3) / 2;
  return (
    <View style={styles.list}>
      {images.length === 1 ? (
        <Pressable onPress={() => onOpenImage(images[0])} accessibilityRole="imagebutton" accessibilityLabel={images[0].name}>
          <Image
            source={{ uri: images[0].url }}
            style={[styles.single, { width, height: width }]}
            contentFit="cover"
            transition={150}
            recyclingKey={images[0].id}
          />
        </Pressable>
      ) : images.length > 1 ? (
        <View style={[styles.grid, { width }]}>
          {images.map((img) => (
            <Pressable key={img.id} onPress={() => onOpenImage(img)} accessibilityLabel={img.name}>
              <Image
                source={{ uri: img.url }}
                style={[styles.cell, { width: cell, height: cell }]}
                contentFit="cover"
                transition={150}
                recyclingKey={img.id}
              />
            </Pressable>
          ))}
        </View>
      ) : null}

      {videos.length === 1 ? (
        <VideoTile video={videos[0]} width={width} height={Math.round(width * 0.62)} onPress={() => onOpenVideo(videos[0])} />
      ) : videos.length > 1 ? (
        <View style={[styles.grid, { width }]}>
          {videos.map((v) => (
            <VideoTile key={v.id} video={v} width={cell} height={cell} compact onPress={() => onOpenVideo(v)} />
          ))}
        </View>
      ) : null}

      {files.map((f) =>
        isVoiceAttachment(f) ? (
          <VoiceMessage key={f.id} file={f} outgoing={outgoing} />
        ) : (
          <FileCard key={f.id} file={f} outgoing={outgoing} />
        ),
      )}
    </View>
  );
}

/** Dark tile with a play button; the player itself only exists while watching. */
function VideoTile({
  video,
  width,
  height,
  compact,
  onPress,
}: {
  video: Attachment;
  width: number;
  height: number;
  compact?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Play video ${video.name}`}
      style={({ pressed }) => [styles.videoTile, { width, height }, pressed && { opacity: 0.8 }]}
    >
      <View style={[styles.playBadge, compact && styles.playBadgeSmall]}>
        <Ionicons name="play" size={compact ? 18 : 26} color={colors.white} style={{ marginLeft: 2 }} />
      </View>
      {!compact ? (
        <View style={styles.videoMeta}>
          <Ionicons name="videocam" size={12} color={colors.white} />
          <Text style={styles.videoMetaText} numberOfLines={1}>
            {[video.name, formatBytes(video.sizeBytes)].filter(Boolean).join(" · ")}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function FileCard({ file, outgoing }: { file: Attachment; outgoing: boolean }) {
  const [busy, setBusy] = useState<"preview" | "share" | null>(null);

  const onPreview = async () => {
    if (busy) return;
    setBusy("preview");
    try {
      const opened = await previewAttachment(file);
      if (!opened && file.url.startsWith("http")) {
        await openUrl(file.url);
      }
    } catch {
      if (file.url.startsWith("http")) {
        void openUrl(file.url);
      } else {
        Alert.alert("Couldn't open file", "Please try again.");
      }
    } finally {
      setBusy(null);
    }
  };

  const onShare = async () => {
    if (busy) return;
    setBusy("share");
    try {
      await shareAttachment(file);
    } catch (e) {
      Alert.alert("Couldn't share file", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={[styles.file, { backgroundColor: outgoing ? colors.quoteBgOut : colors.quoteBgIn }]}>
      <Pressable
        onPress={() => void onPreview()}
        disabled={busy !== null}
        accessibilityRole="button"
        accessibilityLabel={`Open ${file.name}`}
        style={({ pressed }) => [styles.fileMain, pressed && { opacity: 0.7 }]}
      >
        <View style={styles.fileIcon}>
          {busy === "preview" ? (
            <ActivityIndicator size="small" color={colors.textPrimary} />
          ) : (
            <Ionicons name="document-text" size={22} color={colors.textPrimary} />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.fileName} numberOfLines={2}>
            {file.name}
          </Text>
          <Text style={styles.fileMeta} numberOfLines={1}>
            {[formatBytes(file.sizeBytes), fileExtension(file.name)].filter(Boolean).join(" · ")}
          </Text>
        </View>
      </Pressable>
      <Pressable
        onPress={() => void onShare()}
        disabled={busy !== null}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={`Share ${file.name}`}
        style={({ pressed }) => [styles.fileShareBtn, pressed && { opacity: 0.6 }]}
      >
        {busy === "share" ? (
          <ActivityIndicator size="small" color={colors.textPrimary} />
        ) : (
          <Ionicons name="share-outline" size={20} color={colors.textPrimary} />
        )}
      </Pressable>
    </View>
  );
}

type ViewerBusy = "share" | "save" | "copy" | null;

function useViewerActions(attachment: Attachment) {
  const [busy, setBusy] = useState<ViewerBusy>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const flash = useCallback((text: string) => {
    setNotice(text);
    setTimeout(() => setNotice((cur) => (cur === text ? null : cur)), 1800);
  }, []);

  const onShare = useCallback(async () => {
    if (busy) return;
    setBusy("share");
    try {
      await shareAttachment(attachment);
    } catch (e) {
      Alert.alert("Couldn't share", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(null);
    }
  }, [attachment, busy]);

  const onSave = useCallback(async () => {
    if (busy) return;
    setBusy("save");
    try {
      await saveAttachmentToPhotos(attachment);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      flash("Saved to Photos");
    } catch (e) {
      Alert.alert("Couldn't save", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(null);
    }
  }, [attachment, busy, flash]);

  const onCopy = useCallback(async () => {
    if (busy) return;
    setBusy("copy");
    try {
      await copyImageAttachment(attachment);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      flash("Image copied");
    } catch (e) {
      Alert.alert("Couldn't copy", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(null);
    }
  }, [attachment, busy, flash]);

  return { busy, notice, onShare, onSave, onCopy };
}

/** Full-screen picture with close, Share, Save to Photos, and Copy Image. */
export function ImageViewer({ image, onClose }: { image: Attachment | null; onClose: () => void }) {
  return (
    <Modal visible={Boolean(image)} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.viewer}>
        {image ? <ImageScreen key={image.id} image={image} onClose={onClose} /> : null}
      </View>
    </Modal>
  );
}

function ImageScreen({ image, onClose }: { image: Attachment; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [failed, setFailed] = useState(false);
  const actions = useViewerActions(image);

  return (
    <View style={styles.viewer}>
      <Image
        source={{ uri: image.url }}
        style={{ width, height: height - insets.top - insets.bottom - 120 }}
        contentFit="contain"
        onError={() => setFailed(true)}
      />
      {failed ? <Text style={styles.viewerError}>{"Couldn't load this picture."}</Text> : null}
      <ViewerBar top={insets.top} title={image.name} onClose={onClose} />
      <ViewerFooter
        bottom={insets.bottom}
        busy={actions.busy}
        notice={actions.notice}
        showCopy
        onShare={() => void actions.onShare()}
        onSave={() => void actions.onSave()}
        onCopy={() => void actions.onCopy()}
      />
    </View>
  );
}

/** Full-screen video with native controls, Share, and Save to Photos. */
export function VideoViewer({ video, onClose }: { video: Attachment | null; onClose: () => void }) {
  return (
    <Modal visible={Boolean(video)} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.viewer}>
        {video ? <VideoScreen key={video.id} video={video} onClose={onClose} /> : null}
      </View>
    </Modal>
  );
}

function VideoScreen({ video, onClose }: { video: Attachment; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const actions = useViewerActions(video);
  const player = useVideoPlayer(video.url, (p) => {
    p.play();
  });
  return (
    <View style={styles.viewer}>
      <VideoView
        player={player}
        style={[styles.video, { marginTop: insets.top + 56, marginBottom: insets.bottom + 64 }]}
        contentFit="contain"
        nativeControls
        fullscreenOptions={{ enable: false }}
        allowsPictureInPicture={false}
      />
      <ViewerBar top={insets.top} title={video.name} onClose={onClose} />
      <ViewerFooter
        bottom={insets.bottom}
        busy={actions.busy}
        notice={actions.notice}
        showCopy={false}
        onShare={() => void actions.onShare()}
        onSave={() => void actions.onSave()}
      />
    </View>
  );
}

function ViewerBar({ top, title, onClose }: { top: number; title: string; onClose: () => void }) {
  return (
    <View style={[styles.viewerBar, { top }]}>
      <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
        <Ionicons name="close" size={28} color={colors.white} />
      </Pressable>
      <Text style={styles.viewerTitle} numberOfLines={1}>
        {title}
      </Text>
      <View style={styles.viewerSpacer} />
    </View>
  );
}

function ViewerFooter({
  bottom,
  busy,
  notice,
  showCopy,
  onShare,
  onSave,
  onCopy,
}: {
  bottom: number;
  busy: ViewerBusy;
  notice: string | null;
  showCopy: boolean;
  onShare: () => void;
  onSave: () => void;
  onCopy?: () => void;
}) {
  return (
    <>
      {notice ? (
        <View pointerEvents="none" style={[styles.viewerNoticeWrap, { bottom: bottom + 76 }]}>
          <View style={styles.viewerNotice}>
            <Text style={styles.viewerNoticeText}>{notice}</Text>
          </View>
        </View>
      ) : null}
      <View style={[styles.viewerFooter, { paddingBottom: Math.max(bottom, space.md) }]}>
        <ViewerAction
          icon="share-outline"
          label="Share"
          loading={busy === "share"}
          disabled={busy !== null}
          onPress={onShare}
        />
        <ViewerAction
          icon="download-outline"
          label="Save"
          loading={busy === "save"}
          disabled={busy !== null}
          onPress={onSave}
        />
        {showCopy && onCopy ? (
          <ViewerAction
            icon="copy-outline"
            label="Copy"
            loading={busy === "copy"}
            disabled={busy !== null}
            onPress={onCopy}
          />
        ) : null}
      </View>
    </>
  );
}

function ViewerAction({
  icon,
  label,
  loading,
  disabled,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  loading: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.viewerAction, pressed && { opacity: 0.65 }, disabled && !loading && { opacity: 0.45 }]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={colors.white} />
      ) : (
        <Ionicons name={icon} size={22} color={colors.white} />
      )}
      <Text style={styles.viewerActionLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { gap: 4 },
  single: { borderRadius: radius.md, backgroundColor: colors.surfaceElevated },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 3 },
  cell: { borderRadius: radius.sm, backgroundColor: colors.surfaceElevated },
  videoTile: {
    borderRadius: radius.md,
    backgroundColor: "#0B0B0C",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  playBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  playBadgeSmall: { width: 40, height: 40, borderRadius: 20 },
  videoMeta: {
    position: "absolute",
    left: 8,
    right: 8,
    bottom: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  videoMetaText: { ...type.caption, color: colors.white, flex: 1 },
  video: { flex: 1, width: "100%" },
  file: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingVertical: space.sm,
    paddingLeft: space.sm,
    paddingRight: space.xs,
    borderRadius: radius.md,
    minWidth: 220,
  },
  fileMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  fileIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  fileName: { ...type.subhead, color: colors.textPrimary },
  fileMeta: { ...type.footnote, color: colors.textSecondary, marginTop: 2 },
  fileShareBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  viewer: { flex: 1, backgroundColor: "#000", alignItems: "center", justifyContent: "center" },
  viewerBar: {
    position: "absolute",
    left: 0,
    right: 0,
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: space.lg,
    gap: space.md,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  viewerTitle: { ...type.subhead, color: colors.white, flex: 1, textAlign: "center" },
  viewerSpacer: { width: 28 },
  viewerError: { ...type.subhead, color: colors.textSecondary, position: "absolute" },
  viewerFooter: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingTop: space.sm,
    paddingHorizontal: space.lg,
    backgroundColor: "rgba(0,0,0,0.65)",
  },
  viewerAction: {
    minWidth: 64,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  viewerActionLabel: { ...type.caption, color: colors.white },
  viewerNoticeWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
  },
  viewerNotice: {
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  viewerNoticeText: { ...type.footnote, color: colors.textPrimary },
});
