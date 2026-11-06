import { useState } from "react";
import { Linking, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import { VideoView, useVideoPlayer } from "expo-video";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Attachment } from "@/lib/types";
import { fileExtension, formatBytes } from "@/lib/format";
import { openUrl } from "@/lib/panel-links";
import { colors, radius, space, type } from "@/theme";
import { VoiceMessage, isVoiceAttachment } from "@/features/voice/VoiceMessage";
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
  const open = () => {
    if (file.url.startsWith("http")) void openUrl(file.url);
  };
  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={file.name}
      style={({ pressed }) => [styles.file, { backgroundColor: outgoing ? colors.quoteBgOut : colors.quoteBgIn }, pressed && { opacity: 0.7 }]}
    >
      <View style={styles.fileIcon}>
        <Ionicons name="document-text" size={22} color={colors.textPrimary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.fileName} numberOfLines={2}>
          {file.name}
        </Text>
        <Text style={styles.fileMeta} numberOfLines={1}>
          {[formatBytes(file.sizeBytes), fileExtension(file.name)].filter(Boolean).join(" · ")}
        </Text>
      </View>
      <Ionicons name="download-outline" size={20} color={colors.textSecondary} />
    </Pressable>
  );
}

/** Full-screen picture with a close button; "Open" hands it to the system. */
export function ImageViewer({ image, onClose }: { image: Attachment | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [failed, setFailed] = useState(false);
  return (
    <Modal visible={Boolean(image)} transparent={false} animationType="fade" onRequestClose={onClose}>
      <View style={styles.viewer}>
        {image ? (
          <Image
            source={{ uri: image.url }}
            style={{ width, height: height - insets.top - insets.bottom - 56 }}
            contentFit="contain"
            onError={() => setFailed(true)}
          />
        ) : null}
        {failed ? <Text style={styles.viewerError}>{"Couldn't load this picture."}</Text> : null}
        <ViewerBar top={insets.top} title={image?.name ?? ""} url={image?.url ?? null} onClose={onClose} />
      </View>
    </Modal>
  );
}

/** Full-screen video with the native controls; the player lives only while open. */
export function VideoViewer({ video, onClose }: { video: Attachment | null; onClose: () => void }) {
  return (
    <Modal visible={Boolean(video)} transparent={false} animationType="fade" onRequestClose={onClose}>
      {video ? <VideoScreen video={video} onClose={onClose} /> : null}
    </Modal>
  );
}

function VideoScreen({ video, onClose }: { video: Attachment; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const player = useVideoPlayer(video.url, (p) => {
    p.play();
  });
  return (
    <View style={styles.viewer}>
      <VideoView
        player={player}
        style={[styles.video, { marginTop: insets.top + 56, marginBottom: insets.bottom }]}
        contentFit="contain"
        nativeControls
        fullscreenOptions={{ enable: false }}
        allowsPictureInPicture={false}
      />
      <ViewerBar top={insets.top} title={video.name} url={video.url} onClose={onClose} />
    </View>
  );
}

function ViewerBar({ top, title, url, onClose }: { top: number; title: string; url: string | null; onClose: () => void }) {
  return (
    <View style={[styles.viewerBar, { top }]}>
      <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Close">
        <Ionicons name="close" size={28} color={colors.white} />
      </Pressable>
      <Text style={styles.viewerTitle} numberOfLines={1}>
        {title}
      </Text>
      <Pressable
        onPress={() => url && void Linking.openURL(url).catch(() => {})}
        hitSlop={12}
        accessibilityLabel="Open in browser"
      >
        <Ionicons name="open-outline" size={24} color={colors.white} />
      </Pressable>
    </View>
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
    gap: space.sm,
    padding: space.sm,
    borderRadius: radius.md,
    minWidth: 220,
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
  viewerError: { ...type.subhead, color: colors.textSecondary, position: "absolute" },
});
