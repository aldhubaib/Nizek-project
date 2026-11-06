import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Message } from "@/lib/types";
import { REACTION_EMOJIS } from "@/lib/types";
import { colors, radius, space } from "@/theme";
import { Sheet, SheetItem, SheetSeparator } from "@/components/Sheet";
import { isCardMessage } from "./cards";

const EDIT_WINDOW_MS = 24 * 60 * 60 * 1000;

export type MessageAction = "reply" | "copy" | "star" | "edit" | "delete";

/** Long-press menu: the emoji bar on top (as on WhatsApp), then the actions. */
export type ActionTarget = { message: Message; openedAt: number };

export function MessageActions({
  target,
  memberId,
  canReply,
  onClose,
  onReact,
  onAction,
}: {
  target: ActionTarget | null;
  memberId: string;
  canReply: boolean;
  onClose: () => void;
  onReact: (emoji: string) => void;
  onAction: (a: MessageAction) => void;
}) {
  const m = target?.message ?? null;
  const own = m?.authorId === memberId;
  // Cards (reminders, comments, rejections, proof videos…) can be replied to,
  // reacted to, copied and starred, but never edited or deleted — as on the panel.
  const plain = m ? !isCardMessage(m) : false;
  const fresh = m && target ? target.openedAt - new Date(m.createdAt).getTime() < EDIT_WINDOW_MS : false;
  const hasText = Boolean(m?.body.trim());

  return (
    <Sheet visible={Boolean(m)} onClose={onClose}>
      {m ? (
        <>
          <View style={styles.emojiRow}>
            {REACTION_EMOJIS.map((e) => {
              const mine = m.reactions.some((r) => r.emoji === e && r.memberIds.includes(memberId));
              return (
                <Pressable
                  key={e}
                  onPress={() => onReact(e)}
                  accessibilityRole="button"
                  accessibilityLabel={`React ${e}`}
                  style={({ pressed }) => [styles.emoji, mine && styles.emojiMine, pressed && { transform: [{ scale: 1.15 }] }]}
                >
                  <Text style={styles.emojiText}>{e}</Text>
                </Pressable>
              );
            })}
          </View>
          <SheetSeparator />
          {canReply ? <SheetItem icon="arrow-undo-outline" label="Reply" onPress={() => onAction("reply")} /> : null}
          {hasText ? <SheetItem icon="copy-outline" label="Copy" onPress={() => onAction("copy")} /> : null}
          <SheetItem
            icon={m.important ? "star" : "star-outline"}
            label={m.important ? "Unstar" : "Star"}
            onPress={() => onAction("star")}
          />
          {own && plain && fresh && hasText ? (
            <SheetItem icon="pencil-outline" label="Edit" onPress={() => onAction("edit")} />
          ) : null}
          {own ? (
            <>
              <SheetSeparator />
              <SheetItem icon="trash-outline" label="Delete" destructive onPress={() => onAction("delete")} />
            </>
          ) : null}
        </>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  emojiRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingVertical: space.sm,
    paddingHorizontal: space.sm,
  },
  emoji: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  emojiMine: { backgroundColor: colors.surfaceElevated },
  emojiText: { fontSize: 26 },
});
