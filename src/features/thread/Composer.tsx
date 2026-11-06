import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputSelectionChangeEvent,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import * as Haptics from "expo-haptics";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Message, ThreadMeta } from "@/lib/types";
import { filterMentionables, mentionQueryAt, type Mentionable } from "@/lib/mentions";
import { formatBytes } from "@/lib/format";
import { colors, memberColor, radius, space, type } from "@/theme";
import { IconButton } from "@/components/IconButton";
import { Sheet, SheetItem } from "@/components/Sheet";
import { Avatar } from "@/components/Avatar";
import { previewOf } from "./MessageBubble";
import type { LocalFile } from "./useThread";
import { useVoiceRecorder } from "@/features/voice/useVoiceRecorder";
import { RecordButton, RecordingStrip } from "@/features/voice/RecordButton";

const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_FILES = 6;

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

/** True while the keyboard is up, so the bar can sit flush on it. */
function useKeyboardVisible(): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const showEvent = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
    const hideEvent = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
    const s = Keyboard.addListener(showEvent, () => setVisible(true));
    const h = Keyboard.addListener(hideEvent, () => setVisible(false));
    return () => {
      s.remove();
      h.remove();
    };
  }, []);
  return visible;
}

export function Composer({ meta, mode, memberId, onCancelMode, onSend, onSaveEdit, onTyping }: Props) {
  const insets = useSafeAreaInsets();
  const keyboardUp = useKeyboardVisible();
  const bottomPad = keyboardUp ? space.sm : Math.max(insets.bottom, space.sm);
  const inputRef = useRef<TextInputInstance>(null);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Mentionable[]>([]);
  const [files, setFiles] = useState<LocalFile[]>([]);
  const [caret, setCaret] = useState(0);
  const [attachOpen, setAttachOpen] = useState(false);
  const [saving, setSaving] = useState(false);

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
    setText(v);
    if (v.trim()) onTyping();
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
      <View style={[styles.blocked, { paddingBottom: bottomPad }]}>
        <Ionicons name={blocked.icon} size={16} color={colors.textSecondary} />
        <Text style={styles.blockedText}>{blocked.text}</Text>
      </View>
    );
  }

  const replyTo = mode.kind === "new" ? mode.replyTo : null;

  return (
    <View style={[styles.wrap, { paddingBottom: bottomPad }]}>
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

      {mode.kind === "edit" ? (
        <ContextStrip
          icon="pencil"
          tint={colors.primary}
          title="Edit message"
          body={mode.message.body}
          onClose={cancel}
        />
      ) : replyTo ? (
        <ContextStrip
          icon="arrow-undo"
          tint={memberColor(replyTo.authorId)}
          title={replyTo.authorId === memberId ? "You" : replyTo.authorName}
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

      <View style={styles.bar}>
        {voice.recording ? (
          <IconButton name="trash-outline" size={24} color={colors.danger} label="Cancel recording" onPress={cancelVoice} />
        ) : mode.kind === "new" ? (
          <IconButton name="add" size={28} color={colors.textSecondary} label="Attach" onPress={() => setAttachOpen(true)} />
        ) : (
          <IconButton name="close" size={26} color={colors.textSecondary} label="Cancel edit" onPress={cancel} />
        )}
        {voice.recording ? (
          <RecordingStrip elapsedMs={voice.elapsedMs} />
        ) : (
          <View style={styles.inputWrap}>
            <TextInput
              ref={inputRef}
              value={text}
              onChangeText={onChangeText}
              onSelectionChange={onSelectionChange}
              placeholder={meta.replyOnly ? "Reply…" : "Message"}
              placeholderTextColor={colors.placeholder}
              style={styles.input}
              multiline
              keyboardAppearance="dark"
              selectionColor={colors.primary}
              editable={!saving}
              accessibilityLabel="Message"
            />
          </View>
        )}
        {showMic ? (
          <RecordButton
            recording={voice.recording}
            onStart={startVoice}
            onFinish={onFinishVoice}
            onCancel={cancelVoice}
          />
        ) : (
          <IconButton
            name={mode.kind === "edit" ? "checkmark" : "send"}
            size={20}
            filled
            disabled={!canSend || saving}
            label={mode.kind === "edit" ? "Save" : "Send"}
            onPress={() => void submit()}
          />
        )}
      </View>

      <Sheet visible={attachOpen} onClose={() => setAttachOpen(false)}>
        <SheetItem icon="images-outline" label="Photo library" onPress={() => void pickPhotos(false)} />
        <SheetItem icon="camera-outline" label="Camera" onPress={() => void pickPhotos(true)} />
        <SheetItem icon="document-outline" label="Document" onPress={() => void pickDocuments()} />
      </Sheet>
    </View>
  );
}

function ContextStrip({
  icon,
  tint,
  title,
  body,
  thumb,
  onClose,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  tint: string;
  title: string;
  body: string;
  thumb?: string | null;
  onClose: () => void;
}) {
  return (
    <View style={styles.strip}>
      <View style={[styles.stripBar, { backgroundColor: tint }]} />
      <Ionicons name={icon} size={16} color={tint} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.stripTitle, { color: tint }]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.stripBody} numberOfLines={1}>
          {body}
        </Text>
      </View>
      {thumb ? <Image source={{ uri: thumb }} style={styles.stripThumb} contentFit="cover" /> : null}
      <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Cancel">
        <Ionicons name="close" size={20} color={colors.textSecondary} />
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
  wrap: { backgroundColor: colors.composerBg, paddingTop: 6 },
  bar: { flexDirection: "row", alignItems: "flex-end", paddingHorizontal: space.sm, gap: 6 },
  inputWrap: {
    flex: 1,
    minHeight: 36,
    maxHeight: 140,
    borderRadius: 18,
    backgroundColor: colors.inputBg,
    paddingHorizontal: 14,
    justifyContent: "center",
  },
  input: {
    ...type.body,
    color: colors.textPrimary,
    paddingTop: 7,
    paddingBottom: 7,
    maxHeight: 140,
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
    marginHorizontal: space.sm,
    marginBottom: 6,
    paddingRight: space.sm,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.inputBg,
    overflow: "hidden",
  },
  stripBar: { width: 4, alignSelf: "stretch" },
  stripTitle: { ...type.footnote, fontWeight: "600" },
  stripBody: { ...type.footnote, color: colors.textSecondary, marginTop: 1 },
  stripThumb: { width: 36, height: 36, borderRadius: radius.sm },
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
