import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import type { Attachment } from "@/lib/types";
import { fileExtension, formatBytes } from "@/lib/format";
import { openUrl } from "@/lib/panel-links";
import { colors, radius, space, type } from "@/theme";
import { VoiceMessage, isVoiceAttachment } from "@/features/voice/VoiceMessage";
import { previewAttachment, shareAttachment } from "@/features/share/export";
import { isVideoAttachment } from "./cards";
import { formatDuration, useVideoPoster } from "./video-poster";
import type { MediaOpen } from "./MediaViewer";
import { useSwipeBlocker } from "./SwipeToReply";

/** One picture or video on its own. */
const SINGLE = 200;
/** Each tile when a message carries several, scrolled sideways like Slack. */
const TILE = 136;
const TILE_GAP = 6;
const TILE_RADIUS = 14;

export type MediaHandlers = {
  onOpenMedia: (open: MediaOpen) => void;
};

/** Pictures and videos, in the order they were sent. */
export function mediaOf(attachments: Attachment[]): Attachment[] {
  return attachments.filter((a) => a.isImage || isVideoAttachment(a));
}

/**
 * Pictures and videos as compact rounded tiles (one tile, or a sideways row
 * with a count above it), voice notes as a playable pill, everything else as
 * a document card.
 */
export function AttachmentList({
  attachments,
  outgoing,
  onOpenMedia,
  onLongPress,
  width = SINGLE,
  compact = false,
  sentAt,
}: {
  attachments: Attachment[];
  outgoing: boolean;
  onOpenMedia: (media: Attachment[], index: number) => void;
  /** Holding a tile opens the message menu, like holding the bubble. */
  onLongPress?: () => void;
  /** Widest the media row may be; a single tile never grows past `SINGLE`. */
  width?: number;
  /** True when the message also carries text: single media uses the compact tile size. */
  compact?: boolean;
  /** Message time, for a voice note's unplayed dot. */
  sentAt?: string | null;
}) {
  const blockSwipe = useSwipeBlocker();
  const media = mediaOf(attachments);
  const files = attachments.filter((a) => !a.isImage && !isVideoAttachment(a));
  const single = Math.min(compact ? TILE : SINGLE, width);
  // A sideways ScrollView does not size to its content, so the row gets an
  // exact width: all the tiles, or the room there is (the rest scrolls).
  const stripContentWidth = media.length * TILE + (media.length - 1) * TILE_GAP;
  const rowWidth = Math.min(width, stripContentWidth);
  const scrollable = media.length > 1 && stripContentWidth > width;
  return (
    <View style={styles.list}>
      {media.length === 1 ? (
        <MediaTile item={media[0]} size={single} onPress={() => onOpenMedia(media, 0)} onLongPress={onLongPress} />
      ) : media.length > 1 ? (
        <View style={{ width: rowWidth }} onTouchStart={scrollable ? blockSwipe : undefined}>
          <Text style={styles.count}>{`${media.length} attachments`}</Text>
          <ScrollView
            horizontal
            scrollEnabled={scrollable}
            onScrollBeginDrag={scrollable ? blockSwipe : undefined}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.strip}
            style={styles.stripView}
          >
            {media.map((item, i) => (
              <MediaTile key={item.id} item={item} size={TILE} onPress={() => onOpenMedia(media, i)} onLongPress={onLongPress} />
            ))}
          </ScrollView>
        </View>
      ) : null}

      {files.map((f) =>
        isVoiceAttachment(f) ? (
          <VoiceMessage key={f.id} file={f} outgoing={outgoing} sentAt={sentAt} width={width} onLongPress={onLongPress} />
        ) : (
          <FileCard key={f.id} file={f} outgoing={outgoing} />
        ),
      )}
    </View>
  );
}

function MediaTile({
  item,
  size,
  onPress,
  onLongPress,
}: {
  item: Attachment;
  size: number;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const video = isVideoAttachment(item);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={250}
      accessibilityRole={video ? "button" : "imagebutton"}
      accessibilityLabel={video ? `Play video ${item.name}` : item.name}
      style={({ pressed }) => [styles.tile, { width: size, height: size }, pressed && styles.tilePressed]}
    >
      {video ? (
        <VideoPoster url={item.url} />
      ) : (
        <Image source={{ uri: item.url }} style={styles.fill} contentFit="cover" transition={150} recyclingKey={item.id} />
      )}
    </Pressable>
  );
}

function VideoPoster({ url }: { url: string }) {
  const poster = useVideoPoster(url);
  return (
    <>
      {poster.image ? <Image source={poster.image} style={styles.fill} contentFit="cover" transition={150} /> : null}
      <View style={styles.videoBadge}>
        <Ionicons name="play" size={12} color={colors.white} />
        <Text style={styles.videoBadgeText}>{poster.duration != null ? formatDuration(poster.duration) : "Video"}</Text>
      </View>
    </>
  );
}

type DocStyle = {
  label: string;
  extLabel: string;
  icon: keyof typeof Ionicons.glyphMap;
  tint: string;
  tintBg: string;
};

function docStyleFor(file: Attachment): DocStyle {
  const ext = fileExtension(file.name).toLowerCase();
  const mime = (file.contentType ?? "").toLowerCase();
  if (ext === "pdf" || mime === "application/pdf") {
    return { label: "PDF Document", extLabel: "PDF", icon: "document-text", tint: "#FF453A", tintBg: "rgba(255, 69, 58, 0.16)" };
  }
  if (["doc", "docx", "rtf", "pages", "odt"].includes(ext) || mime.includes("word")) {
    return { label: "Word Document", extLabel: ext.toUpperCase() || "DOC", icon: "document", tint: "#0A84FF", tintBg: "rgba(10, 132, 255, 0.16)" };
  }
  if (["xls", "xlsx", "csv", "numbers", "ods"].includes(ext) || mime.includes("spreadsheet") || mime.includes("excel")) {
    return { label: "Spreadsheet", extLabel: ext.toUpperCase() || "XLS", icon: "grid", tint: "#30D158", tintBg: "rgba(48, 209, 88, 0.16)" };
  }
  if (["ppt", "pptx", "key", "odp"].includes(ext) || mime.includes("presentation") || mime.includes("powerpoint")) {
    return { label: "Presentation", extLabel: ext.toUpperCase() || "PPT", icon: "easel", tint: "#FF9F0A", tintBg: "rgba(255, 159, 10, 0.16)" };
  }
  if (["zip", "rar", "7z", "tar", "gz", "tgz"].includes(ext) || mime.includes("zip") || mime.includes("archive")) {
    return { label: "Archive", extLabel: ext.toUpperCase() || "ZIP", icon: "archive", tint: "#BF5AF2", tintBg: "rgba(191, 90, 242, 0.16)" };
  }
  if (["json", "xml", "yml", "yaml", "ts", "tsx", "js", "jsx", "py", "md", "txt", "html", "css", "sql", "sh"].includes(ext) || mime.startsWith("text/")) {
    return { label: "Text / Code", extLabel: ext.toUpperCase() || "TXT", icon: "code-slash", tint: "#64D2FF", tintBg: "rgba(100, 210, 255, 0.16)" };
  }
  if (["fig", "sketch", "psd", "ai", "svg", "eps"].includes(ext)) {
    return { label: "Design File", extLabel: ext.toUpperCase() || "FILE", icon: "color-palette", tint: "#FF375F", tintBg: "rgba(255, 55, 95, 0.16)" };
  }
  return {
    label: ext ? `${ext.toUpperCase()} File` : "Document",
    extLabel: ext.toUpperCase() || "FILE",
    icon: "document-outline",
    tint: colors.textSecondary,
    tintBg: "rgba(255, 255, 255, 0.08)",
  };
}

function FileCard({ file, outgoing }: { file: Attachment; outgoing: boolean }) {
  const [busy, setBusy] = useState<"preview" | "share" | null>(null);
  const doc = docStyleFor(file);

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
        <View style={[styles.fileIcon, { backgroundColor: doc.tintBg }]}>
          {busy === "preview" ? (
            <ActivityIndicator size="small" color={doc.tint} />
          ) : (
            <>
              <Ionicons name={doc.icon} size={20} color={doc.tint} />
              <Text style={[styles.fileExtBadge, { color: doc.tint }]} numberOfLines={1} allowFontScaling={false}>
                {doc.extLabel.slice(0, 4)}
              </Text>
            </>
          )}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.fileName} numberOfLines={2}>
            {file.name}
          </Text>
          <Text style={styles.fileMeta} numberOfLines={1}>
            {[doc.label, formatBytes(file.sizeBytes)].filter(Boolean).join(" · ")}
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

const styles = StyleSheet.create({
  list: { gap: 4 },
  count: { ...type.caption, color: colors.textSecondary, marginBottom: 4, marginHorizontal: 4 },
  stripView: { flexGrow: 0, overflow: "hidden" },
  strip: { gap: TILE_GAP },
  tile: {
    borderRadius: TILE_RADIUS,
    overflow: "hidden",
    backgroundColor: colors.surfaceElevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.08)",
  },
  tilePressed: { opacity: 0.8 },
  fill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  videoBadge: {
    position: "absolute",
    left: 6,
    bottom: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    height: 22,
    borderRadius: radius.pill,
    backgroundColor: "rgba(0,0,0,0.6)",
  },
  videoBadgeText: { ...type.caption, color: colors.white, fontWeight: "600", fontVariant: ["tabular-nums"] },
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
    width: 44,
    height: 48,
    borderRadius: radius.sm,
    backgroundColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
    gap: 1,
  },
  fileExtBadge: {
    fontSize: 9,
    lineHeight: 11,
    fontWeight: "800",
    letterSpacing: 0.3,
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
});
