import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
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
  type TextInputInstance,
  type TextInputSelectionChangeEvent,
  type TextLayoutEvent,
} from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useKeyboardHandler } from "react-native-keyboard-controller";
import { GlassView } from "expo-glass-effect";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import * as Clipboard from "expo-clipboard";
import { Directory, File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import * as Haptics from "expo-haptics";
import type { Message, ThreadMeta } from "@/lib/types";
import { filterMentionables, mentionQueryAt, type Mentionable } from "@/lib/mentions";
import { formatBytes } from "@/lib/format";
import { colors, memberColor, radius, space, type } from "@/theme";
import { liquidGlass } from "@/components/liquid-glass";
import { IconButton } from "@/components/IconButton";
import { Sheet, SheetItem, SheetSeparator } from "@/components/Sheet";
import { Avatar } from "@/components/Avatar";
import { previewOf } from "./MessageBubble";
import type { LocalFile } from "./useThread";
import type { StagedShareDraft } from "@/features/share/draft-handoff";
import { useVoiceRecorder } from "@/features/voice/useVoiceRecorder";
import { RecordButton, RecordingStrip } from "@/features/voice/RecordButton";
import { useVideoPoster } from "./video-poster";
import { addNativeImagePasteListener } from "../../../modules/native-image-paste";

const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_FILES = 6;
/** Pending attachment tiles inside the composer card. */
const TILE = 72;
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

const MAX_LINES = 8;
/** Gap between the text and a side button while the composer is still one row. */
const BUTTON_GAP = 8;
/**
 * Inset of the text once the buttons have dropped to their own row.
 * The line then runs from this edge to the matching edge, past where the
 * mic and send sit.
 */
const TEXT_EDGE = 16;
/** Grow while there is still about this much room before the trailing button. */
const GROW_GAP = 14;
/** Stay grown until the line would clear the trailing button by this much. */
const COLLAPSE_GAP = 48;
const ZWSP = "\u200b";

/**
 * A bare Return has no glyph, so the measurer drops that line and the field
 * never grows. A zero-width space keeps every line, including empty ones.
 */
function measureSource(value: string): string {
  if (value.length === 0) return " ";
  return `${ZWSP}${value}`.replaceAll("\n", `\n${ZWSP}`);
}

type LaidLine = { text: string; x: number; y: number; width: number; height: number };

function isWordChar(ch: string | undefined): boolean {
  return !!ch && ch !== ZWSP && ch !== "\n" && ch !== "-" && ch !== "–" && ch !== "—" && !/\s/.test(ch);
}

/**
 * A continuous run that wraps gets a hyphen at the break. A line the author
 * ended (Return) does not. Marks sit just past the last glyph of a soft wrap.
 */
function hyphenMarks(source: string, lines: LaidLine[], fieldWidth: number): { x: number; y: number; height: number }[] {
  let cursor = 0;
  const marks: { x: number; y: number; height: number }[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i];
    if (source[cursor] === ZWSP && !line.text.startsWith(ZWSP)) cursor += 1;
    const chunk = line.text;
    if (chunk.length === 0) {
      if (source[cursor] === "\n") cursor += 1;
      continue;
    }
    if (source.startsWith(chunk, cursor)) {
      cursor += chunk.length;
    } else {
      const visible = chunk.replaceAll(ZWSP, "");
      if (visible.length === 0) {
        if (source[cursor] === "\n") cursor += 1;
        continue;
      }
      const at = source.indexOf(visible, cursor);
      if (at < 0 || at - cursor > 4) break;
      cursor = at + visible.length;
    }
    if (source[cursor] === "\n") {
      cursor += 1;
      continue;
    }
    const before = chunk.replaceAll(ZWSP, "").at(-1);
    const after = source[cursor] === ZWSP ? source[cursor + 1] : source[cursor];
    if (isWordChar(before) && isWordChar(after) && line.width >= fieldWidth - 24) {
      marks.push({ x: Math.round(line.x + line.width), y: Math.round(line.y), height: Math.round(line.height) || LINE_HEIGHT });
    }
  }
  return marks;
}

function sameMarks(a: { x: number; y: number }[], b: { x: number; y: number }[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((mark, i) => mark.x === b[i].x && mark.y === b[i].y);
}

/**
 * The text field reports its own frame back as "content size", so driving the
 * height from that number oscillates (a bare Return) and then locks at the
 * first wrap (two lines, caret clipped below). A plain Text measures the
 * glyphs once, with no feedback into the field.
 */
function GrowingInput({
  inputRef,
  value,
  width,
  onChangeText,
  onSelectionChange,
  onMetrics,
  onIntrinsic,
  onFocus,
  onBlur,
  placeholder,
  editable,
  accessibilityLabel,
}: {
  inputRef: RefObject<TextInputInstance | null>;
  value: string;
  width: number;
  onChangeText: (value: string) => void;
  onSelectionChange: (e: TextInputSelectionChangeEvent) => void;
  onMetrics: (metrics: { lines: number; lineWidth: number }) => void;
  onIntrinsic?: (width: number) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  placeholder: string;
  editable: boolean;
  accessibilityLabel: string;
}) {
  const [measured, setMeasured] = useState<{ lines: number; height: number; marks: { x: number; y: number; height: number }[] }>({
    lines: 1,
    height: LINE_HEIGHT,
    marks: [],
  });
  const lines = measured.lines;
  const fieldHeight = Math.ceil((measured.height / lines) * Math.min(lines, MAX_LINES));
  const source = measureSource(value);

  const onTextLayout = (e: TextLayoutEvent) => {
    const laid = e.nativeEvent.lines;
    const hardLines = value.length === 0 ? 1 : value.split("\n").length;
    const nextLines = Math.max(hardLines, laid.length, 1);
    const lineH = Math.max(LINE_HEIGHT, laid[0]?.height ?? LINE_HEIGHT);
    const sum = laid.reduce((total, line) => total + line.height, 0);
    const nextHeight = Math.max(LINE_HEIGHT, Math.ceil(sum + Math.max(0, nextLines - laid.length) * lineH));
    const marks = nextLines > MAX_LINES ? [] : hyphenMarks(source, laid, width);
    setMeasured((prev) =>
      prev.lines === nextLines && prev.height === nextHeight && sameMarks(prev.marks, marks) ? prev : { lines: nextLines, height: nextHeight, marks },
    );
    onMetrics({ lines: nextLines, lineWidth: Math.ceil(laid[0]?.width ?? 0) });
  };

  const onIntrinsicLayout = (e: TextLayoutEvent) => {
    const laid = e.nativeEvent.lines;
    const hardLines = source.split("\n").length;
    const widest = Math.ceil(Math.max(0, ...laid.map((line) => line.width)));
    // A paragraph that wraps the probe is wider than any composer line.
    onIntrinsic?.(laid.length > hardLines ? 4096 : widest);
  };

  return (
    <View style={{ width: width > 0 ? width : undefined }}>
      {width > 0 ? (
        <View pointerEvents="none" style={styles.measureWrap}>
          <Text accessible={false} style={[styles.input, { width }]} onTextLayout={onTextLayout}>
            {source}
          </Text>
          <Text accessible={false} style={[styles.input, styles.intrinsicProbe]} onTextLayout={onIntrinsicLayout}>
            {source}
          </Text>
        </View>
      ) : null}
      {measured.marks.map((mark, i) => (
        <Text
          key={`${mark.y}:${mark.x}:${i}`}
          accessible={false}
          pointerEvents="none"
          style={[styles.input, styles.hyphen, { left: mark.x, top: mark.y, height: mark.height, lineHeight: mark.height }]}
        >
          -
        </Text>
      ))}
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChangeText}
        onSelectionChange={onSelectionChange}
        onFocus={onFocus}
        onBlur={onBlur}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        style={[styles.input, width > 0 && { width }, { height: fieldHeight }, lines > 1 && styles.inputGrown]}
        multiline
        scrollEnabled={lines > MAX_LINES}
        submitBehavior="newline"
        keyboardAppearance="dark"
        selectionColor={colors.primary}
        editable={editable}
        accessibilityLabel={accessibilityLabel}
      />
    </View>
  );
}

export type ComposerMode =
  | { kind: "new"; replyTo: Message | null }
  | { kind: "edit"; message: Message };

type Props = {
  meta: ThreadMeta;
  mode: ComposerMode;
  memberId: string;
  /** Draft handed off from the OS share picker (`/share`). */
  incomingDraft?: StagedShareDraft | null;
  /** Laid-out height of the bar, so the thread can clear a growing composer. */
  onHeight?: (height: number) => void;
  onCancelMode: () => void;
  onSend: (input: { text: string; mentions: Mentionable[]; files: LocalFile[] }) => void;
  onSaveEdit: (messageId: string, body: string) => Promise<void>;
  onTyping: () => void;
};

export function Composer({ meta, mode, memberId, incomingDraft, onHeight, onCancelMode, onSend, onSaveEdit, onTyping }: Props) {
  const inputRef = useRef<TextInputInstance>(null);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Mentionable[]>([]);
  const [files, setFiles] = useState<LocalFile[]>([]);
  const [caret, setCaret] = useState(0);
  const [attachOpen, setAttachOpen] = useState(false);
  const [hasClipboardImage, setHasClipboardImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lines, setLines] = useState(1);
  const [lineWidth, setLineWidth] = useState(140);
  const [slotWidth, setSlotWidth] = useState(0);
  const [intrinsic, setIntrinsic] = useState(0);
  const [focused, setFocused] = useState(false);
  const [grown, setGrown] = useState(false);
  const { width: screenW } = useWindowDimensions();
  const textRef = useRef("");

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

  // Hydrate an incoming OS share draft once per staged draft id.
  const incomingId = incomingDraft?.id ?? null;
  const [seenIncomingId, setSeenIncomingId] = useState<number | null>(null);
  if (incomingDraft && incomingId !== seenIncomingId && mode.kind === "new") {
    setSeenIncomingId(incomingId);
    if (incomingDraft.draft.text) {
      setText((prev) => (prev.trim() ? `${prev.trim()}\n${incomingDraft.draft.text}` : incomingDraft.draft.text));
    }
    if (incomingDraft.draft.files.length > 0) {
      setFiles((prev) => [...prev, ...incomingDraft.draft.files].slice(0, MAX_FILES));
    }
  }

  // Focus the box when a reply, edit, or incoming share arrives.
  const focusKey =
    mode.kind === "edit"
      ? `edit:${mode.message.id}`
      : mode.replyTo
        ? `reply:${mode.replyTo.id}`
        : incomingDraft
          ? `share:${incomingDraft.id}`
          : null;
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
    setText(v);
    if (v.trim()) onTyping();
  };

  const onMetrics = (metrics: { lines: number; lineWidth: number }) => {
    setLines((prev) => (prev === metrics.lines ? prev : metrics.lines));
    if (metrics.lines === 1) setLineWidth((prev) => (prev === metrics.lineWidth ? prev : metrics.lineWidth));
  };
  const onIntrinsic = (width: number) => setIntrinsic((prev) => (prev === width ? prev : width));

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

  const openAttachMenu = useCallback(() => {
    setAttachOpen(true);
    void Clipboard.hasImageAsync().then(setHasClipboardImage, () => setHasClipboardImage(false));
  }, []);

  // Native iOS callout menu ("Paste" right next to Select / Copy) attaches
  // copied screenshots and images directly into the composer tray.
  useEffect(() => {
    if (mode.kind !== "new") return;
    const sub = addNativeImagePasteListener((img) => {
      addFiles([
        {
          uri: img.uri,
          name: img.name,
          mimeType: img.mimeType,
          size: img.size || null,
          isImage: true,
          width: img.width,
          height: img.height,
        },
      ]);
    });
    return () => sub.remove();
  }, [mode.kind, addFiles]);

  const stageClipboardImage = useCallback(
    async (dataUri: string, size?: { width: number; height: number }) => {
      try {
        const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUri);
        const mimeType = match ? match[1].toLowerCase() : "image/png";
        const base64 = match ? match[2] : dataUri;
        const ext = mimeType.includes("jpeg") || mimeType.includes("jpg") ? "jpg" : "png";
        const dir = new Directory(Paths.cache, "paste");
        if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
        const file = new File(dir, `pasted-${Date.now()}.${ext}`);
        await file.write(base64, { encoding: "base64" });
        addFiles([
          {
            uri: file.uri,
            name: file.name,
            mimeType,
            size: file.size || null,
            isImage: true,
            width: size?.width,
            height: size?.height,
          },
        ]);
      } catch {
        Alert.alert("Couldn't paste image", "Please try again.");
      }
    },
    [addFiles],
  );

  const pasteClipboardImage = async () => {
    setAttachOpen(false);
    try {
      const img = await Clipboard.getImageAsync({ format: "png" });
      if (!img?.data) return;
      await stageClipboardImage(img.data, img.size);
    } catch {
      Alert.alert("Couldn't paste image", "Please try again.");
    }
  };

  const pickPhotos = async (camera: boolean) => {
    setAttachOpen(false);
    try {
      if (camera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert("Camera is off", "Allow camera access in Settings to take a photo or video.");
          return;
        }
      }
      const res = camera
        ? await ImagePicker.launchCameraAsync({ quality: 0.85, mediaTypes: ["images", "videos"] })
        : await ImagePicker.launchImageLibraryAsync({
            quality: 0.85,
            mediaTypes: ["images", "videos"],
            allowsMultipleSelection: true,
            selectionLimit: MAX_FILES,
          });
      if (res.canceled) return;
      addFiles(
        res.assets.map((a, i) => {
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
        }),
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
  // One row until the line is about to run into the trailing button, or the
  // author presses Return. Then the buttons drop down and the text takes the
  // full width of the capsule, so that first line gains the room the buttons left.
  const textPadRest = SIDE_INSET + BUTTON + BUTTON_GAP;
  const openNarrow = Math.max(40, screenW - OPEN_INSET * 2 - textPadRest * 2);
  // Compare against the single-row width, never the width growth itself
  // produces, or the capsule widens and immediately collapses.
  const restingNarrow = Math.max(40, screenW - REST_INSET * 2 - textPadRest * 2);
  const singleNarrow = focused ? openNarrow : restingNarrow;
  const crowded = text.trim().length > 0 && intrinsic >= singleNarrow - (grown ? COLLAPSE_GAP : GROW_GAP);
  const nextGrown = mode.kind === "new" && !voice.recording && (text.includes("\n") || crowded || files.length > 0);
  if (nextGrown !== grown) setGrown(nextGrown);
  const wrapped = mode.kind === "edit" && lines > 1;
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
    const inset = grown || wrapped ? OPEN_INSET : REST_INSET + (OPEN_INSET - REST_INSET) * keyboardProgress.value;
    return { paddingHorizontal: inset };
  }, [grown, wrapped]);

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
      <View style={styles.blocked} onLayout={(e) => onHeight?.(e.nativeEvent.layout.height)}>
        <Ionicons name={blocked.icon} size={16} color={colors.textSecondary} />
        <Text style={styles.blockedText}>{blocked.text}</Text>
      </View>
    );
  }

  const replyTo = mode.kind === "new" ? mode.replyTo : null;
  // Single row: the line stops short of the buttons. Once grown, it runs edge
  // to edge and the buttons sit on the next row, which is the extra room.
  const textInset = grown ? TEXT_EDGE : textPadRest;
  const textWidth = slotWidth > 0 ? Math.max(40, slotWidth - textInset * 2) : 0;
  const reportHeight = (h: number) => onHeight?.(h);

  const leading = voice.recording ? (
    <IconButton name="trash-outline" size={22} color={colors.danger} label="Cancel recording" onPress={cancelVoice} style={styles.side} />
  ) : mode.kind === "new" ? (
    <IconButton name="add" size={26} color={colors.textPrimary} label="Attach" onPress={openAttachMenu} style={styles.side} />
  ) : (
    <IconButton name="close" size={22} color={colors.textPrimary} label="Cancel edit" onPress={cancel} style={styles.side} />
  );

  const field = voice.recording ? (
    <View style={[styles.inputRow, { paddingLeft: textPadRest, paddingRight: textPadRest }]}>
      <RecordingStrip elapsedMs={voice.elapsedMs} />
    </View>
  ) : (
    <View
      style={[
        styles.inputSlot,
        grown ? styles.inputSlotGrown : styles.inputSlotRest,
        { paddingLeft: textInset, paddingRight: textInset },
      ]}
      onLayout={(e) => {
        const next = Math.round(e.nativeEvent.layout.width);
        setSlotWidth((prev) => (prev === next ? prev : next));
      }}
    >
      <GrowingInput
        inputRef={inputRef}
        value={text}
        width={textWidth}
        onChangeText={onChangeText}
        onSelectionChange={onSelectionChange}
        onMetrics={onMetrics}
        onIntrinsic={onIntrinsic}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder="Message"
        editable={!saving}
        accessibilityLabel="Message"
      />
    </View>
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
      <Animated.View style={frameStyle} pointerEvents="box-none" onLayout={(e) => reportHeight(e.nativeEvent.layout.height)}>
        <View style={styles.editRow}>
          <Pressable onPress={cancel} accessibilityRole="button" accessibilityLabel="Cancel edit" style={styles.editSide}>
            <Ionicons name="close" size={20} color={colors.textPrimary} />
          </Pressable>
          <View style={[styles.editBubble, wrapped ? styles.editBubbleTall : { width: hug }]}>
            <GrowingInput
              inputRef={inputRef}
              value={text}
              width={Math.max(40, hug - 24)}
              onChangeText={onChangeText}
              onSelectionChange={onSelectionChange}
              onMetrics={onMetrics}
              placeholder="Message"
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
    <Animated.View style={frameStyle} pointerEvents="box-none" onLayout={(e) => reportHeight(e.nativeEvent.layout.height)}>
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

      <ComposerShell grown={grown}>
        {files.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            contentContainerStyle={styles.tray}
            style={styles.trayView}
          >
            {files.map((f, i) => (
              <PendingTile key={`${f.uri}-${i}`} file={f} onRemove={() => setFiles((prev) => prev.filter((_, j) => j !== i))} />
            ))}
          </ScrollView>
        ) : null}
        {field}
        <View style={[styles.toolbar, grown ? styles.toolbarGrown : styles.toolbarRest]} pointerEvents="box-none">
          {leading}
          <View style={styles.toolbarGap} />
          {trailing}
        </View>
      </ComposerShell>

      <Sheet visible={attachOpen} onClose={() => setAttachOpen(false)}>
        <SheetItem icon="images-outline" label="Photos & videos" onPress={() => void pickPhotos(false)} />
        <SheetItem icon="camera-outline" label="Camera" onPress={() => void pickPhotos(true)} />
        <SheetItem icon="document-outline" label="Document" onPress={() => void pickDocuments()} />
        {hasClipboardImage ? (
          <>
            <SheetSeparator />
            {Clipboard.isPasteButtonAvailable ? (
              <View style={styles.pasteRow}>
                <Text style={styles.pasteLabel}>Clipboard image</Text>
                <Clipboard.ClipboardPasteButton
                  acceptedContentTypes={["image"]}
                  displayMode="iconAndLabel"
                  cornerStyle="capsule"
                  backgroundColor={colors.primary}
                  foregroundColor={colors.white}
                  imageOptions={{ format: "png" }}
                  style={styles.pasteButton}
                  onPress={(payload) => {
                    setAttachOpen(false);
                    if (payload.type === "image") {
                      void stageClipboardImage(payload.data, payload.size);
                    }
                  }}
                />
              </View>
            ) : (
              <SheetItem icon="clipboard-outline" label="Paste image" onPress={() => void pasteClipboardImage()} />
            )}
          </>
        ) : null}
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

/** A picked file waiting to be sent: a rounded square with an × in its corner. */
function PendingTile({ file, onRemove }: { file: LocalFile; onRemove: () => void }) {
  const video = Boolean(file.mimeType?.startsWith("video/"));
  const audio = Boolean(file.mimeType?.startsWith("audio/"));
  return (
    <View style={styles.tile}>
      {file.isImage ? (
        <Image source={{ uri: file.uri }} style={styles.tileFill} contentFit="cover" />
      ) : video ? (
        <PendingVideo uri={file.uri} />
      ) : (
        <View style={styles.tileDoc}>
          <Ionicons name={audio ? "mic" : "document-text"} size={22} color={audio ? colors.primary : colors.textPrimary} />
          <Text style={styles.tileDocName} numberOfLines={2}>
            {file.name}
          </Text>
          {file.size ? <Text style={styles.tileDocSize}>{formatBytes(file.size)}</Text> : null}
        </View>
      )}
      <Pressable onPress={onRemove} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${file.name}`} style={styles.tileRemove}>
        <Ionicons name="close" size={13} color={colors.white} />
      </Pressable>
    </View>
  );
}

function PendingVideo({ uri }: { uri: string }) {
  const poster = useVideoPoster(uri);
  return (
    <>
      {poster.image ? <Image source={poster.image} style={styles.tileFill} contentFit="cover" /> : null}
      <View style={styles.tilePlay}>
        <Ionicons name="play" size={12} color={colors.white} />
      </View>
    </>
  );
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
    width: "100%",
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
    paddingBottom: 2,
  },
  pillSolid: { backgroundColor: colors.inputBg },
  side: { width: BUTTON, height: BUTTON },
  trail: { width: BUTTON, height: BUTTON },
  trailLayer: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
  toolbar: { flexDirection: "row", alignItems: "center" },
  // Absolute children ignore the capsule's padding, so the inset lives here.
  toolbarRest: { position: "absolute", left: SIDE_INSET, right: SIDE_INSET, top: 0, bottom: 0 },
  toolbarGrown: { position: "relative", alignSelf: "stretch", paddingHorizontal: SIDE_INSET },
  toolbarGap: { flex: 1 },
  input: {
    ...type.body,
    color: colors.textPrimary,
    padding: 0,
    margin: 0,
  },
  inputSlot: { minWidth: 0 },
  inputSlotRest: {
    flex: 1,
    justifyContent: "center",
  },
  inputSlotGrown: {
    alignSelf: "stretch",
    paddingTop: 12,
    paddingBottom: 4,
  },
  inputSingle: { textAlignVertical: "center" },
  measureWrap: { position: "absolute", opacity: 0, left: 0, top: 0, right: 0 },
  intrinsicProbe: { position: "absolute", left: 0, top: 0, width: 4096 },
  hyphen: { position: "absolute" },
  inputRow: {
    flex: 1,
    paddingTop: 0,
    paddingBottom: 0,
  },
  inputGrown: { textAlignVertical: "top" },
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
    minWidth: 0,
  },
  editBubbleTall: { flex: 1, maxWidth: "78%" },
  editInput: {
    ...type.body,
    color: colors.textPrimary,
    padding: 0,
    margin: 0,
    maxHeight: INPUT_MAX,
  },
  trayView: { flexGrow: 0, alignSelf: "stretch" },
  tray: { gap: space.sm, paddingHorizontal: 12, paddingTop: 12 },
  tile: {
    width: TILE,
    height: TILE,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: colors.surfaceElevated,
  },
  tileFill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  tileDoc: { flex: 1, alignItems: "center", justifyContent: "center", gap: 2, paddingHorizontal: 6 },
  tileDocName: { ...type.caption, color: colors.textPrimary, textAlign: "center" },
  tileDocSize: { ...type.caption, color: colors.textSecondary },
  tileRemove: {
    position: "absolute",
    top: 5,
    right: 5,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.65)",
  },
  tilePlay: {
    position: "absolute",
    left: 5,
    bottom: 5,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.6)",
  },
  pasteRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    paddingHorizontal: space.md,
  },
  pasteLabel: { ...type.body, color: colors.textPrimary },
  pasteButton: { width: 108, height: 36 },
});
