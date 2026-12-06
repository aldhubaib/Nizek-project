import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ListRenderItemInfo,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import * as MediaLibrary from "expo-media-library";
import Animated from "react-native-reanimated";
import { useSheetMotion } from "@/components/sheet-motion";
import { colors, radius, space, type } from "@/theme";
import type { LocalFile } from "./useThread";
import { formatDuration } from "./video-poster";

const TILE = 94;
const TILE_RADIUS = 18;
const RECENT_LIMIT = 25;

type StripItem =
  | { kind: "camera"; key: string }
  | { kind: "permission"; key: string; denied: boolean }
  | { kind: "asset"; key: string; asset: MediaLibrary.AssetMetadata };

type Props = {
  visible: boolean;
  maxFiles: number;
  remainingSlots: number;
  onClose: () => void;
  onAddFiles: (files: LocalFile[]) => void;
  onRecordAudio: () => void;
};

/** `AssetMetadata.duration` from `expo-media-library` is in milliseconds on iOS and Android. */
function formatClipDuration(durationMs: number | null): string {
  if (durationMs == null || !Number.isFinite(durationMs) || durationMs <= 0) return "";
  return formatDuration(Math.max(1, Math.round(durationMs / 1000)));
}

function guessMimeType(filename: string | null, isVideo: boolean): string {
  const ext = filename?.split(".").pop()?.toLowerCase();
  if (isVideo) {
    if (ext === "mov") return "video/quicktime";
    if (ext === "webm") return "video/webm";
    return "video/mp4";
  }
  if (ext === "png") return "image/png";
  if (ext === "gif") return "image/gif";
  if (ext === "webp") return "image/webp";
  if (ext === "heic" || ext === "heif") return "image/heic";
  return "image/jpeg";
}

function mapPickerAssets(assets: ImagePicker.ImagePickerAsset[]): LocalFile[] {
  return assets.map((a, i) => {
    const isVideo = a.type === "video" || Boolean(a.mimeType?.startsWith("video/"));
    return {
      uri: a.uri,
      name: a.fileName ?? `${isVideo ? "video" : "photo"}-${Date.now()}-${i}.${isVideo ? "mp4" : "jpg"}`,
      mimeType: a.mimeType ?? (isVideo ? "video/mp4" : "image/jpeg"),
      size: a.fileSize ?? null,
      isImage: !isVideo,
      width: a.width,
      height: a.height,
    };
  });
}

/**
 * Slack-style attachment bottom sheet: 1-tap camera, recent gallery scroller
 * with multi-select, native View Library picker, audio/video clips, and files.
 */
export function AttachSheet({
  visible,
  maxFiles,
  remainingSlots,
  onClose,
  onAddFiles,
  onRecordAudio,
}: Props) {
  const insets = useSafeAreaInsets();
  const [assets, setAssets] = useState<MediaLibrary.AssetMetadata[]>([]);
  const [permState, setPermState] = useState<"unknown" | "granted" | "ask" | "denied">("unknown");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [resolving, setResolving] = useState(false);
  const [seenVisible, setSeenVisible] = useState(visible);

  if (visible !== seenVisible) {
    setSeenVisible(visible);
    if (visible) {
      setSelectedIds([]);
      setResolving(false);
    }
  }

  // On iOS, presenting a native picker while a RN <Modal> is still dismissing
  // can be dropped by UIKit. Queue the picker and fire it from `onDismiss`.
  const pendingActionRef = useRef<(() => void) | null>(null);

  const flushPendingAction = useCallback(() => {
    const fn = pendingActionRef.current;
    pendingActionRef.current = null;
    if (fn) fn();
  }, []);

  const closeAndRun = useCallback(
    (fn: () => void) => {
      if (Platform.OS === "ios") {
        pendingActionRef.current = fn;
        onClose();
      } else {
        onClose();
        fn();
      }
    },
    [onClose],
  );

  const loadRecent = useCallback(async () => {
    try {
      const items = await new MediaLibrary.Query()
        .within(MediaLibrary.AssetField.MEDIA_TYPE, [MediaLibrary.MediaType.IMAGE, MediaLibrary.MediaType.VIDEO])
        .orderBy({ key: MediaLibrary.AssetField.CREATION_TIME, ascending: false })
        .limit(RECENT_LIMIT)
        .exeForMetadata();
      setAssets(items);
    } catch {
      setAssets([]);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void (async () => {
      try {
        const perm = await MediaLibrary.getPermissionsAsync(false, ["photo", "video"]);
        if (cancelled) return;
        if (perm.granted) {
          setPermState("granted");
          await loadRecent();
        } else {
          setPermState(perm.canAskAgain ? "ask" : "denied");
          setAssets([]);
        }
      } catch {
        if (!cancelled) setPermState("ask");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, loadRecent]);

  const requestPhotosPermission = useCallback(async () => {
    if (permState === "denied") {
      void Linking.openSettings().catch(() => {});
      return;
    }
    try {
      const perm = await MediaLibrary.requestPermissionsAsync(false, ["photo", "video"]);
      if (perm.granted) {
        setPermState("granted");
        await loadRecent();
      } else {
        setPermState(perm.canAskAgain ? "ask" : "denied");
      }
    } catch {
      Alert.alert("Couldn't access photos", "Please try again.");
    }
  }, [permState, loadRecent]);

  const launchCamera = useCallback(
    (mode: "photo" | "video") => {
      closeAndRun(() => {
        void (async () => {
          try {
            const perm = await ImagePicker.requestCameraPermissionsAsync();
            if (!perm.granted) {
              Alert.alert("Camera is off", "Allow camera access in Settings to take a photo or video.", [
                { text: "Not now", style: "cancel" },
                { text: "Open Settings", onPress: () => void Linking.openSettings().catch(() => {}) },
              ]);
              return;
            }
            const res = await ImagePicker.launchCameraAsync({
              quality: 0.85,
              mediaTypes: mode === "video" ? ["videos"] : ["images"],
            });
            if (res.canceled) return;
            onAddFiles(mapPickerAssets(res.assets));
          } catch {
            Alert.alert("Couldn't open camera", "Please try again.");
          }
        })();
      });
    },
    [closeAndRun, onAddFiles],
  );

  const openNativeLibrary = useCallback(() => {
    if (remainingSlots <= 0) {
      Alert.alert("Too many files", `You can attach up to ${maxFiles} files at a time.`);
      return;
    }
    closeAndRun(() => {
      void (async () => {
        try {
          const res = await ImagePicker.launchImageLibraryAsync({
            quality: 0.85,
            mediaTypes: ["images", "videos"],
            allowsMultipleSelection: true,
            selectionLimit: remainingSlots,
          });
          if (res.canceled) return;
          onAddFiles(mapPickerAssets(res.assets));
        } catch {
          Alert.alert("Couldn't open photos", "Please try again.");
        }
      })();
    });
  }, [closeAndRun, maxFiles, onAddFiles, remainingSlots]);

  const openDocumentPicker = useCallback(() => {
    if (remainingSlots <= 0) {
      Alert.alert("Too many files", `You can attach up to ${maxFiles} files at a time.`);
      return;
    }
    closeAndRun(() => {
      void (async () => {
        try {
          const res = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
          if (res.canceled) return;
          onAddFiles(
            res.assets.map((a) => ({
              uri: a.uri,
              name: a.name,
              mimeType: a.mimeType ?? null,
              size: a.size ?? null,
              isImage: Boolean(a.mimeType?.startsWith("image/")),
            })),
          );
        } catch {
          Alert.alert("Couldn't open files", "Please try again.");
        }
      })();
    });
  }, [closeAndRun, maxFiles, onAddFiles, remainingSlots]);

  const toggleAsset = useCallback(
    (id: string) => {
      setSelectedIds((prev) => {
        if (prev.includes(id)) {
          void Haptics.selectionAsync().catch(() => {});
          return prev.filter((x) => x !== id);
        }
        if (prev.length >= remainingSlots) {
          Alert.alert("Too many files", `You can attach up to ${maxFiles} files at a time.`);
          return prev;
        }
        void Haptics.selectionAsync().catch(() => {});
        return [...prev, id];
      });
    },
    [maxFiles, remainingSlots],
  );

  const confirmSelected = useCallback(async () => {
    if (selectedIds.length === 0 || resolving) return;
    setResolving(true);
    try {
      const byId = new Map(assets.map((a) => [a.id, a]));
      const resolved = await Promise.all(
        selectedIds.map(async (id, i): Promise<LocalFile | null> => {
          const meta = byId.get(id);
          if (!meta) return null;
          const uri = await new MediaLibrary.Asset(id).getUri();
          const isVideo = meta.mediaType === MediaLibrary.MediaType.VIDEO;
          let size: number | null = null;
          if (uri.startsWith("file://")) {
            try {
              const fileSize = new File(uri).size;
              if (fileSize > 0) size = fileSize;
            } catch {}
          }
          return {
            uri,
            name: meta.filename ?? `${isVideo ? "video" : "photo"}-${Date.now()}-${i}.${isVideo ? "mp4" : "jpg"}`,
            mimeType: guessMimeType(meta.filename, isVideo),
            size,
            isImage: !isVideo,
            width: meta.width ?? undefined,
            height: meta.height ?? undefined,
          };
        }),
      );
      const valid = resolved.filter((f): f is LocalFile => f !== null);
      if (valid.length > 0) onAddFiles(valid);
      onClose();
    } catch {
      Alert.alert("Couldn't attach media", "Please try again.");
    } finally {
      setResolving(false);
    }
  }, [assets, onAddFiles, onClose, resolving, selectedIds]);

  const stripData = useMemo<StripItem[]>(() => {
    const items: StripItem[] = [{ kind: "camera", key: "__camera__" }];
    if (permState === "granted") {
      for (const asset of assets) {
        items.push({ kind: "asset", key: asset.id, asset });
      }
    } else if (permState === "ask" || permState === "denied") {
      items.push({ kind: "permission", key: "__permission__", denied: permState === "denied" });
    }
    return items;
  }, [assets, permState]);

  const renderStripItem = useCallback(
    ({ item }: ListRenderItemInfo<StripItem>) => {
      if (item.kind === "camera") {
        return (
          <Pressable
            onPress={() => launchCamera("photo")}
            accessibilityRole="button"
            accessibilityLabel="Take a photo"
            style={({ pressed }) => [styles.tile, styles.cameraTile, pressed && styles.tilePressed]}
          >
            <Ionicons name="camera-outline" size={28} color={colors.textPrimary} />
          </Pressable>
        );
      }
      if (item.kind === "permission") {
        return (
          <Pressable
            onPress={() => void requestPhotosPermission()}
            accessibilityRole="button"
            accessibilityLabel="Allow photo library access"
            style={({ pressed }) => [styles.tile, styles.permTile, pressed && styles.tilePressed]}
          >
            <Ionicons name="images-outline" size={22} color={colors.primaryStrong} />
            <Text style={styles.permText}>{item.denied ? "Open Settings" : "Allow Photos"}</Text>
          </Pressable>
        );
      }
      const order = selectedIds.indexOf(item.asset.id);
      return (
        <GalleryTile
          asset={item.asset}
          selectedIndex={order >= 0 ? order + 1 : null}
          onToggle={() => toggleAsset(item.asset.id)}
        />
      );
    },
    [launchCamera, requestPhotosPermission, selectedIds, toggleAsset],
  );

  const { mounted, backdropStyle, sheetStyle } = useSheetMotion(visible);

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      onRequestClose={onClose}
      onDismiss={flushPendingAction}
      statusBarTranslucent
    >
      <View style={styles.root}>
      <Animated.View style={[styles.backdrop, backdropStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close attachment menu" />
      </Animated.View>
      <Animated.View style={[styles.card, sheetStyle, { marginBottom: Math.max(insets.bottom, space.sm) }]}>
        <View style={styles.grabber} />

        <View style={styles.header}>
          <Text style={styles.headerTitle}>Photos &amp; Videos</Text>
          <Pressable
            onPress={openNativeLibrary}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="View full photo library"
            style={({ pressed }) => pressed && styles.headerActionPressed}
          >
            <Text style={styles.headerAction}>View Library</Text>
          </Pressable>
        </View>

        <FlatList
          horizontal
          data={stripData}
          keyExtractor={(it) => it.key}
          renderItem={renderStripItem}
          extraData={selectedIds}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.strip}
          style={styles.stripList}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={5}
        />

        {selectedIds.length > 0 ? (
          <View style={styles.confirmWrap}>
            <Pressable
              onPress={() => void confirmSelected()}
              disabled={resolving}
              accessibilityRole="button"
              accessibilityLabel={`Add ${selectedIds.length} selected`}
              style={({ pressed }) => [styles.confirmBtn, (pressed || resolving) && styles.confirmBtnPressed]}
            >
              {resolving ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Text style={styles.confirmText}>
                  Add {selectedIds.length} {selectedIds.length === 1 ? "item" : "items"}
                </Text>
              )}
            </Pressable>
          </View>
        ) : null}

        <View style={styles.separator} />

        <View style={styles.actions}>
          <ActionRow
            icon="mic-outline"
            label="Record an Audio Clip"
            onPress={() => closeAndRun(onRecordAudio)}
          />
          <ActionRow icon="videocam-outline" label="Record a Video Clip" onPress={() => launchCamera("video")} />
          <ActionRow icon="document-outline" label="Upload a File" onPress={openDocumentPicker} />
        </View>
      </Animated.View>
      </View>
    </Modal>
  );
}

const GalleryTile = memo(function GalleryTile({
  asset,
  selectedIndex,
  onToggle,
}: {
  asset: MediaLibrary.AssetMetadata;
  selectedIndex: number | null;
  onToggle: () => void;
}) {
  const isVideo = asset.mediaType === MediaLibrary.MediaType.VIDEO;
  const durationLabel = isVideo ? formatClipDuration(asset.duration) : "";
  const selected = selectedIndex !== null;

  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={isVideo ? `Video ${durationLabel}` : "Photo"}
      style={({ pressed }) => [styles.tile, selected && styles.tileSelected, pressed && styles.tilePressed]}
    >
      <Image
        source={{ uri: asset.id }}
        style={styles.fill}
        contentFit="cover"
        transition={120}
        recyclingKey={asset.id}
      />
      {selected ? <View pointerEvents="none" style={styles.selectedScrim} /> : null}
      <View style={[styles.checkCircle, selected && styles.checkCircleSelected]}>
        {selected ? <Text style={styles.checkNumber}>{selectedIndex}</Text> : null}
      </View>
      {isVideo ? (
        <View pointerEvents="none" style={styles.videoBadge}>
          <Ionicons name="play" size={10} color={colors.white} />
          {durationLabel ? <Text style={styles.videoBadgeText}>{durationLabel}</Text> : null}
        </View>
      ) : null}
    </Pressable>
  );
});

function ActionRow({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.actionRow, pressed && styles.actionRowPressed]}
    >
      <Ionicons name={icon} size={22} color={colors.textPrimary} style={styles.actionIcon} />
      <Text style={styles.actionLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.overlay,
  },
  card: {
    marginTop: "auto",
    marginHorizontal: space.sm,
    backgroundColor: colors.surface,
    borderRadius: 24,
    paddingTop: 10,
    paddingBottom: space.md,
    overflow: "hidden",
  },
  grabber: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255,255,255,0.28)",
    marginBottom: space.md,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.lg,
    marginBottom: space.md,
  },
  headerTitle: {
    ...type.title,
    color: colors.textPrimary,
  },
  headerAction: {
    ...type.subhead,
    fontWeight: "600",
    color: colors.primaryStrong,
  },
  headerActionPressed: {
    opacity: 0.65,
  },
  stripList: {
    flexGrow: 0,
  },
  strip: {
    paddingHorizontal: space.lg,
    gap: 10,
  },
  tile: {
    width: TILE,
    height: TILE,
    borderRadius: TILE_RADIUS,
    overflow: "hidden",
    backgroundColor: colors.surfaceElevated,
  },
  cameraTile: {
    backgroundColor: "rgba(255,255,255,0.03)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  permTile: {
    backgroundColor: "rgba(10,132,255,0.1)",
    borderWidth: 1,
    borderColor: "rgba(10,132,255,0.3)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.xs,
    gap: 6,
  },
  permText: {
    ...type.caption,
    color: colors.primaryStrong,
    fontWeight: "600",
    textAlign: "center",
  },
  tileSelected: {
    borderWidth: 2,
    borderColor: colors.primary,
  },
  tilePressed: {
    opacity: 0.8,
  },
  fill: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  selectedScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(10,132,255,0.18)",
  },
  checkCircle: {
    position: "absolute",
    top: 7,
    right: 7,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.white,
    backgroundColor: "rgba(0,0,0,0.38)",
    alignItems: "center",
    justifyContent: "center",
  },
  checkCircleSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  checkNumber: {
    color: colors.white,
    fontSize: 12,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  videoBadge: {
    position: "absolute",
    left: 6,
    bottom: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    height: 20,
    borderRadius: radius.pill,
    backgroundColor: "rgba(0,0,0,0.62)",
  },
  videoBadgeText: {
    ...type.caption,
    color: colors.white,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
  },
  confirmWrap: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
  },
  confirmBtn: {
    height: 44,
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmBtnPressed: {
    opacity: 0.85,
  },
  confirmText: {
    ...type.button,
    color: colors.white,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
    marginTop: space.lg,
    marginBottom: space.xs,
  },
  actions: {
    paddingHorizontal: space.sm,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 13,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
  },
  actionRowPressed: {
    backgroundColor: colors.surfaceElevated,
  },
  actionIcon: {
    width: 34,
  },
  actionLabel: {
    ...type.body,
    color: colors.textPrimary,
    flex: 1,
  },
});
