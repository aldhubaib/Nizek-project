import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Alert,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type TextInputContentSizeChangeEvent,
  type TextInputInstance,
  type TextInputSelectionChangeEvent,
} from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useKeyboardHandler } from "react-native-keyboard-controller";
import { GlassView } from "expo-glass-effect";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import * as Haptics from "expo-haptics";
import type { Message, ThreadMeta } from "@/lib/types";
import { filterMentionables, mentionQueryAt, type Mentionable } from "@/lib/mentions";
import { formatBytes } from "@/lib/format";
import { colors, memberColor, radius, space, type } from "@/theme";
import { liquidGlass } from "@/components/liquid-glass";
import { IconButton } from "@/components/IconButton";
import { Sheet, SheetItem } from "@/components/Sheet";
import { Avatar } from "@/components/Avatar";
import { previewOf } from "./MessageBubble";
import type { LocalFile } from "./useThread";
import { useVoiceRecorder } from "@/features/voice/useVoiceRecorder";
import { RecordButton, RecordingStrip } from "@/features/voice/RecordButton";

const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_FILES = 6;
/** Body line height. Eight lines, then the field scrolls inside itself. */
const LINE_HEIGHT = 22;
/** Eight wrapped lines, including the padding above and below the text. */
const INPUT_MAX = LINE_HEIGHT * 8 + 10;
/**
 * One-line capsule height. ChatGPT's bar is about 52pt tall and 16pt in from
 * the screen; ours was about 44pt tall with the buttons sitting on the rim.
 */
const PILL_HEIGHT = 48;
/**
 * Distance from the capsule edge to the + and the mic.
 * Edit this number to move them in or out.
 */
const SIDE_INSET = 14;
/** Hit size of the + and the mic, so the text starts clear of both. */
const BUTTON = 40;
/**
 * How far the empty capsule sits in from the screen while the keyboard is down.
 * Higher = narrower. Edit this to change the resting width.
 */
const REST_INSET = 36;
/** Inset once the keyboard is up or the text has wrapped. */
const OPEN_INSET = 16;

export type ComposerMode =
  | { kind: "new"; replyTo: Message | null }
  | { kind: "edit"; message: Message };

type Props = {
  meta: ThreadMeta;
  mode: ComposerMode;
  memberId: string;
  onCancelMode: () => void;
  onSend: (input: { text: string; mentions: Mentionable[]; files: LocalFile[] }) => void;
  onSaveEdit: (messageId: string, body: string) => Promise<void>;
  onTyping: () => void;
};

export function Composer({ meta, mode, memberId, onCancelMode, onSend, onSaveEdit, onTyping }: Props) {
  const inputRef = useRef<TextInputInstance>(null);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Mentionable[]>([]);
  const [files, setFiles] = useState<LocalFile[]>([]);
  const [caret, setCaret] = useState(0);
  const [attachOpen, setAttachOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [inputHeight, setInputHeight] = useState(LINE_HEIGHT);
  const [lineWidth, setLineWidth] = useState(140);
  const { width: screenW } = useWindowDimensions();
  const textRef = useRef("");
  const [oneLine, setOneLine] = useState(LINE_HEIGHT + 16);

  // Entering edit mode loads the message text; leaving it clears the box.
  // (Derived during render — the documented way to reset state on a prop change.)
  const editingId = mode.kind === "edit" ? mode.message.id : null;
  const [seenEditingId, setSeenEditingId] = useState<string | null>(editingId);
  if (editingId !== seenEditingId) {
    setSeenEditingId(editingId);
    if (mode.kind === "edit") {
      setText(mode.message.body);
      setPicked([]);
      setFiles([]);
    } else {
      setText("");
    }
  }

  // Focus the box when a reply or edit starts.
  const focusKey = mode.kind === "edit" ? `edit:${mode.message.id}` : mode.replyTo ? `reply:${mode.replyTo.id}` : null;
  useEffect(() => {
    if (!focusKey) return;
    const t = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [focusKey]);

  const blocked = blockedReason(meta);

  // ── Mentions ───────────────────────────────────────────────────────────────
  const canMention = meta.mentionables.length > 0 && mode.kind === "new";
  const mentionQuery = canMention ? mentionQueryAt(text, caret) : null;
  const suggestions = useMemo(
    () => (mentionQuery ? filterMentionables(meta.mentionables, mentionQuery.query, meta.kind !== "direct") : []),
    [mentionQuery, meta.mentionables, meta.kind],
  );

  const pickMention = (m: Mentionable) => {
    if (!mentionQuery) return;
    const before = text.slice(0, mentionQuery.start);
    const after = text.slice(caret);
    const inserted = `@${m.name} `;
    const next = `${before}${inserted}${after}`;
    setText(next);
    setPicked((prev) => (prev.some((p) => p.id === m.id) ? prev : [...prev, m]));
    const pos = before.length + inserted.length;
    setCaret(pos);
    requestAnimationFrame(() => inputRef.current?.setSelection(pos, pos));
  };

  const onSelectionChange = (e: TextInputSelectionChangeEvent) => {
    setCaret(e.nativeEvent.selection.end);
  };

  const onChangeText = (v: string) => {
    textRef.current = v;
    if (!v) setInputHeight(oneLine);
    setText(v);
    if (v.trim()) onTyping();
  };

  const onContentSizeChange = (e: TextInputContentSizeChangeEvent) => {
    const next = Math.ceil(e.nativeEvent.contentSize.height);
    const len = textRef.current.length;
    if (len === 0) setOneLine((prev) => (prev === next ? prev : next));
    if (!textRef.current.includes("\n") && next <= oneLine + 12) {
      const w = Math.ceil(e.nativeEvent.contentSize.width);
      setLineWidth((prev) => (prev === w ? prev : w));
    }
    setInputHeight((prev) => {
      // Once the frame is capped, iOS reports that frame height back. A real
      // shrink falls by about a line, so it still gets through.
      const frameEcho = len > 0 && prev > INPUT_MAX && next <= INPUT_MAX && next >= INPUT_MAX - LINE_HEIGHT;
      if (frameEcho) return prev;
      return prev === next ? prev : next;
    });
  };

  // ── Files ──────────────────────────────────────────────────────────────────
  const addFiles = useCallback((incoming: LocalFile[]) => {
    setFiles((prev) => {
      const room = MAX_FILES - prev.length;
      if (room <= 0) {
        Alert.alert("Too many files", `You can attach up to ${MAX_FILES} files at a time.`);
        return prev;
      }
      const ok = incoming.filter((f) => {
        if (f.size && f.size > MAX_FILE_BYTES) {
          Alert.alert("File too large", `${f.name} is over 100 MB.`);
          return false;
        }
        return true;
      });
      return [...prev, ...ok.slice(0, room)];
    });
  }, []);

  const pickPhotos = async (camera: boolean) => {
    setAttachOpen(false);
    try {
      if (camera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert("Camera is off", "Allow camera access in Settings to take a photo.");
          return;
        }
      }
      const res = camera
        ? await ImagePicker.launchCameraAsync({ quality: 0.85, mediaTypes: ["images"] })
        : await ImagePicker.launchImageLibraryAsync({
            quality: 0.85,
            mediaTypes: ["images"],
            allowsMultipleSelection: true,
            selectionLimit: MAX_FILES,
          });
      if (res.canceled) return;
      addFiles(
        res.assets.map((a, i) => ({
          uri: a.uri,
          name: a.fileName ?? `photo-${Date.now()}-${i}.jpg`,
          mimeType: a.mimeType ?? "image/jpeg",
          size: a.fileSize ?? null,
          isImage: true,
          width: a.width,
          height: a.height,
        })),
      );
    } catch {
      Alert.alert("Couldn't open photos", "Please try again.");
    }
  };

  const pickDocuments = async () => {
    setAttachOpen(false);
    try {
      const res = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
      if (res.canceled) return;
      addFiles(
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
  };

  // ── Voice notes ────────────────────────────────────────────────────────────
  // The mic shows instead of Send while the box is empty (WhatsApp).
  const onSendRef = useRef(onSend);
  useEffect(() => {
    onSendRef.current = onSend;
  });
  const finishVoiceRef = useRef<() => void>(() => {});
  const voice = useVoiceRecorder({ onLimit: () => finishVoiceRef.current() });
  const { start: startRecording, finish: finishRecording, cancel: cancelRecording } = voice;
  // A voice note sent while replying keeps the reply, like WhatsApp.
  const replyToId = mode.kind === "new" ? (mode.replyTo?.id ?? null) : null;
  const finishVoice = useCallback(async () => {
    const file = await finishRecording();
    if (!file) return;
    onSendRef.current({ text: "", mentions: [], files: [file] });
    if (replyToId) onCancelMode();
  }, [finishRecording, replyToId, onCancelMode]);
  useEffect(() => {
    finishVoiceRef.current = () => void finishVoice();
  }, [finishVoice]);
  const onFinishVoice = useCallback(() => void finishVoice(), [finishVoice]);
  const cancelVoice = useCallback(() => void cancelRecording(), [cancelRecording]);
  const startVoice = useCallback(() => {
    Keyboard.dismiss();
    return startRecording();
  }, [startRecording]);
  const showMic = mode.kind === "new" && text.trim().length === 0 && files.length === 0;
  const trail = useSharedValue(showMic ? 0 : 1);
  useEffect(() => {
    trail.value = withTiming(showMic ? 0 : 1, { duration: 180 });
  }, [showMic, trail]);
  const micStyle = useAnimatedStyle(() => ({
    opacity: 1 - trail.value,
    transform: [{ scale: 0.82 + (1 - trail.value) * 0.18 }],
  }));
  const sendStyle = useAnimatedStyle(() => ({
    opacity: trail.value,
    transform: [{ scale: 0.82 + trail.value * 0.18 }],
  }));
  // One line stays a pill. The second row appears only once the text wraps.
  const wrapped = !voice.recording && text.length > 0 && (text.includes("\n") || inputHeight > oneLine + 12);
  // The resting width follows the keyboard frame, so the capsule widens with
  // the keyboard instead of snapping open the moment the field focuses.
  const keyboardProgress = useSharedValue(0);
  useKeyboardHandler(
    {
      onMove: (e) => {
        "worklet";
        keyboardProgress.value = e.progress;
      },
      onInteractive: (e) => {
        "worklet";
        keyboardProgress.value = e.progress;
      },
      onEnd: (e) => {
        "worklet";
        keyboardProgress.value = e.progress;
      },
    },
    [],
  );
  const frameStyle = useAnimatedStyle(() => {
    const inset = wrapped ? OPEN_INSET : REST_INSET + (OPEN_INSET - REST_INSET) * keyboardProgress.value;
    return { paddingHorizontal: inset };
  }, [wrapped]);

  // ── Send / save ────────────────────────────────────────────────────────────
  const canSend = text.trim().length > 0 || files.length > 0;

  const submit = async () => {
    if (!canSend || saving) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (mode.kind === "edit") {
      if (text.trim() === mode.message.body.trim()) {
        onCancelMode();
        setText("");
        return;
      }
      setSaving(true);
      try {
        await onSaveEdit(mode.message.id, text);
        setText("");
        onCancelMode();
      } catch (e) {
        Alert.alert("Couldn't save", e instanceof Error ? e.message : "Please try again.");
      } finally {
        setSaving(false);
      }
      return;
    }
    onSend({ text, mentions: picked, files });
    setText("");
    setPicked([]);
    setFiles([]);
    setCaret(0);
    if (mode.replyTo) onCancelMode();
  };

  const cancel = () => {
    setText("");
    setPicked([]);
    onCancelMode();
  };

  if (blocked) {
    return (
      <View style={styles.blocked}>
        <Ionicons name={blocked.icon} size={16} color={colors.textSecondary} />
        <Text style={styles.blockedText}>{blocked.text}</Text>
      </View>
    );
  }

  const replyTo = mode.kind === "new" ? mode.replyTo : null;
  const fieldHeight = Math.min(Math.max(inputHeight, LINE_HEIGHT), INPUT_MAX);
  const scrolling = inputHeight > INPUT_MAX;

  const leading = voice.recording ? (
    <IconButton name="trash-outline" size={22} color={colors.danger} label="Cancel recording" onPress={cancelVoice} style={styles.side} />
  ) : mode.kind === "new" ? (
    <IconButton name="add" size={26} color={colors.textPrimary} label="Attach" onPress={() => setAttachOpen(true)} style={styles.side} />
  ) : (
    <IconButton name="close" size={22} color={colors.textPrimary} label="Cancel edit" onPress={cancel} style={styles.side} />
  );

  const field = voice.recording ? (
    <View style={styles.inputRow}>
      <RecordingStrip elapsedMs={voice.elapsedMs} />
    </View>
  ) : (
    <TextInput
      ref={inputRef}
      value={text}
      onChangeText={onChangeText}
      onSelectionChange={onSelectionChange}
      onContentSizeChange={onContentSizeChange}
      placeholder="Message"
      placeholderTextColor={colors.placeholder}
      style={[styles.input, wrapped ? [styles.inputGrown, { height: fieldHeight }] : styles.inputRow]}
      multiline
      scrollEnabled={scrolling}
      keyboardAppearance="dark"
      selectionColor={colors.primary}
      editable={!saving}
      accessibilityLabel="Message"
    />
  );

  const trailing = (
    <View style={styles.trail}>
      <Animated.View style={[styles.trailLayer, micStyle]} pointerEvents={showMic ? "auto" : "none"}>
        <RecordButton recording={voice.recording} onStart={startVoice} onFinish={onFinishVoice} onCancel={cancelVoice} />
      </Animated.View>
      <Animated.View style={[styles.trailLayer, sendStyle]} pointerEvents={showMic ? "none" : "auto"}>
        <IconButton
          name={mode.kind === "edit" ? "checkmark" : "arrow-up"}
          size={20}
          filled
          disabled={!canSend || saving}
          label={mode.kind === "edit" ? "Save" : "Send"}
          onPress={() => void submit()}
        />
      </Animated.View>
    </View>
  );

  if (mode.kind === "edit") {
    const editMax = Math.max(120, screenW - 120);
    const hug = Math.min(editMax, Math.max(lineWidth + 28, 88));
    return (
      <Animated.View style={frameStyle} pointerEvents="box-none">
        <View style={styles.editRow}>
          <Pressable onPress={cancel} accessibilityRole="button" accessibilityLabel="Cancel edit" style={styles.editSide}>
            <Ionicons name="close" size={20} color={colors.textPrimary} />
          </Pressable>
          <View style={[styles.editBubble, wrapped ? styles.editBubbleTall : { width: hug }]}>
            <TextInput
              ref={inputRef}
              value={text}
              onChangeText={onChangeText}
              onSelectionChange={onSelectionChange}
              onContentSizeChange={onContentSizeChange}
              placeholder="Message"
              placeholderTextColor={colors.placeholder}
              style={[styles.editInput, wrapped && { height: fieldHeight }]}
              multiline
              scrollEnabled={scrolling}
              keyboardAppearance="dark"
              selectionColor={colors.primary}
              editable={!saving}
              accessibilityLabel="Edit message"
            />
          </View>
          <Pressable
            onPress={() => void submit()}
            disabled={!canSend || saving}
            accessibilityRole="button"
            accessibilityLabel="Save edit"
            style={[styles.editCheck, (!canSend || saving) && styles.editCheckOff]}
          >
            <Ionicons name="checkmark" size={20} color={colors.white} />
          </Pressable>
        </View>
      </Animated.View>
    );
  }

  return (
    <Animated.View style={frameStyle} pointerEvents="box-none">
      {suggestions.length > 0 ? (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.suggestions}
        >
          {suggestions.map((s) => (
            <Pressable key={s.id} onPress={() => pickMention(s)} style={styles.suggestion} accessibilityRole="button">
              {s.id === "__all__" ? (
                <View style={[styles.allGlyph]}>
                  <Ionicons name="people" size={14} color={colors.white} />
                </View>
              ) : (
                <Avatar name={s.name} size={24} color={memberColor(s.id)} />
              )}
              <Text style={styles.suggestionText} numberOfLines={1}>
                {s.id === "__all__" ? "Everyone" : s.name}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {replyTo ? (
        <ContextStrip
          title={`Reply to ${replyTo.authorId === memberId ? "You" : replyTo.authorName}`}
          body={previewOf(replyTo)}
          thumb={replyTo.attachments.find((a) => a.isImage)?.url ?? null}
          onClose={onCancelMode}
        />
      ) : null}

      {files.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.files}>
          {files.map((f, i) => (
            <View key={`${f.uri}-${i}`} style={styles.fileChip}>
              {f.isImage ? (
                <Image source={{ uri: f.uri }} style={styles.fileThumb} contentFit="cover" />
              ) : (
                <View style={[styles.fileThumb, styles.fileDoc]}>
                  <Ionicons name="document-text" size={20} color={colors.textPrimary} />
                </View>
              )}
              <View style={{ flexShrink: 1 }}>
                <Text style={styles.fileName} numberOfLines={1}>
                  {f.name}
                </Text>
                {f.size ? <Text style={styles.fileSize}>{formatBytes(f.size)}</Text> : null}
              </View>
              <Pressable
                onPress={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                hitSlop={8}
                accessibilityLabel={`Remove ${f.name}`}
              >
                <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}

      <ComposerShell grown={wrapped}>
        {field}
        <View style={[styles.toolbar, wrapped ? styles.toolbarGrown : styles.toolbarRest]} pointerEvents="box-none">
          {leading}
          <View style={styles.toolbarGap} />
          {trailing}
        </View>
      </ComposerShell>

      <Sheet visible={attachOpen} onClose={() => setAttachOpen(false)}>
        <SheetItem icon="images-outline" label="Photo library" onPress={() => void pickPhotos(false)} />
        <SheetItem icon="camera-outline" label="Camera" onPress={() => void pickPhotos(true)} />
        <SheetItem icon="document-outline" label="Document" onPress={() => void pickDocuments()} />
      </Sheet>
    </Animated.View>
  );
}

function ComposerShell({ children, grown }: { children: ReactNode; grown: boolean }) {
  const shape = [styles.pill, grown && styles.pillGrown];
  if (liquidGlass()) {
    return (
      <GlassView glassEffectStyle="regular" colorScheme="dark" isInteractive style={shape}>
        {children}
      </GlassView>
    );
  }
  return <View style={[shape, styles.pillSolid]}>{children}</View>;
}

function ContextStrip({
  title,
  body,
  thumb,
  onClose,
}: {
  title: string;
  body: string;
  thumb?: string | null;
  onClose: () => void;
}) {
  return (
    <View style={styles.strip}>
      <View style={styles.stripBar} />
      <View style={styles.stripText}>
        <Text style={styles.stripTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.stripBody} numberOfLines={1}>
          {body}
        </Text>
      </View>
      {thumb ? <Image source={{ uri: thumb }} style={styles.stripThumb} contentFit="cover" /> : null}
      <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Cancel">
        <Ionicons name="close" size={18} color={colors.textSecondary} />
      </Pressable>
    </View>
  );
}

function blockedReason(meta: ThreadMeta): { icon: keyof typeof Ionicons.glyphMap; text: string } | null {
  if (meta.inactive) {
    return {
      icon: "lock-closed",
      text: meta.kind === "project" || meta.kind === "client" ? "This project is closed. You can read but not write." : "This chat is closed.",
    };
  }
  if (meta.readOnly) {
    return {
      icon: "eye-outline",
      text: meta.kind === "announcements" ? "Only admins can post announcements." : "You can view this chat but not post.",
    };
  }
  return null;
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: PILL_HEIGHT,
    borderRadius: radius.pill,
    overflow: "hidden",
  },
  pillGrown: {
    flexDirection: "column",
    alignItems: "stretch",
    borderRadius: 26,
    paddingTop: 4,
    paddingBottom: 4,
  },
  pillSolid: { backgroundColor: colors.inputBg },
  side: { width: BUTTON, height: BUTTON },
  trail: { width: BUTTON, height: BUTTON },
  trailLayer: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  toolbar: { flexDirection: "row", alignItems: "center" },
  // Absolute children ignore the capsule's padding, so the inset lives here.
  toolbarRest: { position: "absolute", left: SIDE_INSET, right: SIDE_INSET, top: 0, bottom: 0 },
  toolbarGrown: { alignSelf: "stretch", paddingHorizontal: SIDE_INSET },
  toolbarGap: { flex: 1 },
  input: {
    ...type.body,
    color: colors.textPrimary,
    textAlignVertical: "center",
  },
  inputRow: {
    flex: 1,
    paddingTop: 0,
    paddingBottom: 0,
    paddingLeft: SIDE_INSET + BUTTON + 8,
    paddingRight: SIDE_INSET + BUTTON + 8,
  },
  inputGrown: {
    alignSelf: "stretch",
    width: "100%",
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 2,
    textAlignVertical: "top",
  },
  blocked: {
    backgroundColor: colors.composerBg,
    paddingTop: space.md,
    paddingHorizontal: space.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
  },
  blockedText: { ...type.footnote, color: colors.textSecondary, textAlign: "center", flexShrink: 1 },
  suggestions: { paddingHorizontal: space.sm, gap: space.sm, paddingBottom: space.sm },
  suggestion: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 4,
    paddingRight: 12,
    height: 32,
    borderRadius: radius.pill,
    backgroundColor: colors.inputBg,
    maxWidth: 200,
  },
  allGlyph: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" },
  suggestionText: { ...type.subhead, color: colors.textPrimary },
  strip: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    marginBottom: space.sm,
    paddingLeft: 10,
    paddingRight: space.sm,
    paddingVertical: space.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceElevated,
    overflow: "hidden",
  },
  stripBar: { width: 3, alignSelf: "stretch", borderRadius: 2, backgroundColor: colors.primary },
  stripText: { flex: 1, gap: 2 },
  stripTitle: { ...type.footnote, fontWeight: "600", color: colors.primary },
  stripBody: { ...type.footnote, color: colors.textPrimary },
  stripThumb: { width: 36, height: 36, borderRadius: radius.sm },
  editRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "flex-end", gap: space.sm },
  editSide: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.inputBg,
    marginBottom: 2,
  },
  editCheck: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
    marginBottom: 2,
  },
  editCheckOff: { opacity: 0.4 },
  editBubble: {
    backgroundColor: colors.inputBg,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 8,
    maxWidth: "78%",
  },
  editBubbleTall: { flex: 1, maxWidth: "78%" },
  editInput: {
    ...type.body,
    color: colors.textPrimary,
    padding: 0,
    margin: 0,
    maxHeight: INPUT_MAX,
  },
  files: { paddingHorizontal: space.sm, gap: space.sm, paddingBottom: space.sm },
  fileChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingRight: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.inputBg,
    maxWidth: 220,
    overflow: "hidden",
  },
  fileThumb: { width: 44, height: 44, backgroundColor: colors.surfaceElevated },
  fileDoc: { alignItems: "center", justifyContent: "center" },
  fileName: { ...type.footnote, color: colors.textPrimary },
  fileSize: { ...type.caption, color: colors.textSecondary },
});
